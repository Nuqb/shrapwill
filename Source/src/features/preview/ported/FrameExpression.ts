// Evaluates recipe frame-index expressions (`timing: 'expression'`): a JSON tree of typed
// scalar/vector nodes over the clip clock. Only the node kinds, operators, functions and
// clock names below are accepted; nothing is compiled or executed as code. The native
// renderer (scripts/transition-gpu/TextureTiming.cs) implements the same rules so preview
// and export pick identical frames. Booleans are 1/0 and every value is an array of lanes.

export type ExpressionNode = {
  op: string;
  type: string;
  value?: unknown;
  name?: string;
  o?: string;
  fn?: string;
  comps?: number[];
  a?: ExpressionNode;
  b?: ExpressionNode;
  c?: ExpressionNode;
  args?: ExpressionNode[];
};
export type ExpressionClock = {
  time: number;
  effectSpeed?: number;
  duration: number;
  fps: number;
  resolution: readonly [number, number];
};
type Lanes = number[];

const maxNodes = 20000;
const maxDepth = 400;
const widths: Record<string, number> = {
  float: 1,
  int: 1,
  bool: 1,
  vec2: 2,
  vec3: 3,
  vec4: 4,
  ivec2: 2,
  ivec3: 3,
  ivec4: 4,
  bvec2: 2,
  bvec3: 3,
  bvec4: 4,
  mat2: 4,
  mat3: 9,
  mat4: 16,
};
const binaryOperators = ['+', '-', '*', '/', '%', '<', '>', '<=', '>=', '&&', '||', '==', '!='];
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);
const elementwise: Record<string, (...values: number[]) => number> = {
  abs: Math.abs,
  sign: Math.sign,
  floor: Math.floor,
  ceil: Math.ceil,
  fract: (x) => x - Math.floor(x),
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: (y, x) => (x === undefined ? Math.atan(y) : Math.atan2(y, x)),
  exp: Math.exp,
  log: Math.log,
  exp2: (x) => 2 ** x,
  log2: Math.log2,
  sqrt: Math.sqrt,
  inversesqrt: (x) => 1 / Math.sqrt(x),
  radians: (x) => (x * Math.PI) / 180,
  degrees: (x) => (x * 180) / Math.PI,
  mod: (x, y) => x - y * Math.floor(x / y),
  min: Math.min,
  max: Math.max,
  clamp,
  mix: (a, b, t) => a + (b - a) * t,
  step: (edge, x) => (x < edge ? 0 : 1),
  smoothstep: (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  },
  pow: Math.pow,
  round: Math.round,
  trunc: Math.trunc,
};
const dot = (a: Lanes, b: Lanes) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const difference = (a: Lanes, b: Lanes) => broadcast([a, b], (x, y) => x - y);
const reductions: Record<string, (...values: Lanes[]) => Lanes> = {
  length: (a) => [Math.sqrt(dot(a, a))],
  distance: (a, b) => [Math.sqrt(dot(difference(a, b), difference(a, b)))],
  dot: (a, b) => [dot(a, b)],
  normalize: (a) => a.map((x) => x / Math.sqrt(dot(a, a))),
  cross: ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d],
  KeySpline: (p, x) => [keySpline(p, x[0])],
};

export class ExpressionError extends Error {}

/** The host's six-step Newton cubic Bezier easing. */
function keySpline([x1, y1, x2, y2]: Lanes, x: number) {
  if (x1 === y1 && x2 === y2) return x;
  const a = (a1: number, a2: number) => 1 - 3 * a2 + 3 * a1;
  const b = (a1: number, a2: number) => 3 * a2 - 6 * a1;
  const bezier = (t: number, a1: number, a2: number) =>
    ((a(a1, a2) * t + b(a1, a2)) * t + 3 * a1) * t;
  const slope = (t: number, a1: number, a2: number) =>
    3 * a(a1, a2) * t * t + 2 * b(a1, a2) * t + 3 * a1;
  let t = x;
  for (let i = 0; i < 6; i++) {
    const s = slope(t, x1, x2);
    if (s === 0) break;
    t -= (bezier(t, x1, x2) - x) / s;
  }
  return bezier(t, y1, y2);
}

/** Applies `fn` lane by lane; single-lane values broadcast. */
function broadcast(values: Lanes[], fn: (...lanes: number[]) => number): Lanes {
  const size = Math.max(...values.map((value) => value.length));
  return Array.from({ length: size }, (_, i) =>
    fn(...values.map((value) => value[value.length === 1 ? 0 : i])),
  );
}
const isInt = (type: string) => type === 'int' || type.startsWith('ivec');
const isMatrix = (type: string) => type.startsWith('mat');
const truthy = (value: number) => value !== 0 && !Number.isNaN(value);
const flag = (value: boolean) => (value ? 1 : 0);

function matrixProduct(a: Lanes, b: Lanes, typeA: string, typeB: string): Lanes {
  const n = Math.sqrt(widths[isMatrix(typeA) ? typeA : typeB]);
  const column = (m: Lanes, c: number) => m.slice(c * n, c * n + n);
  const row = (m: Lanes, r: number) => Array.from({ length: n }, (_, c) => m[c * n + r]);
  if (isMatrix(typeA) && isMatrix(typeB))
    return Array.from({ length: n * n }, (_, i) =>
      dot(row(a, i % n), column(b, Math.floor(i / n))),
    );
  if (isMatrix(typeA)) return Array.from({ length: n }, (_, r) => dot(row(a, r), b));
  return Array.from({ length: n }, (_, c) => dot(a, column(b, c)));
}

const intDivide = (x: number, y: number) => {
  if (y === 0) throw new ExpressionError('division by zero');
  return Math.trunc(x / y);
};
const arithmetic: Record<string, (x: number, y: number) => number> = {
  '+': (x, y) => x + y,
  '-': (x, y) => x - y,
  '*': (x, y) => x * y,
  '/': (x, y) => x / y,
  '%': (x, y) => x % y,
  '<': (x, y) => flag(x < y),
  '>': (x, y) => flag(x > y),
  '<=': (x, y) => flag(x <= y),
  '>=': (x, y) => flag(x >= y),
  '&&': (x, y) => flag(truthy(x) && truthy(y)),
  '||': (x, y) => flag(truthy(x) || truthy(y)),
};

function binaryValue(node: ExpressionNode, a: Lanes, b: Lanes): Lanes {
  const typeA = node.a!.type,
    typeB = node.b!.type;
  if (node.o === '*' && (isMatrix(typeA) || isMatrix(typeB)) && a.length > 1 && b.length > 1)
    return matrixProduct(a, b, typeA, typeB);
  if (node.o === '==' || node.o === '!=') {
    const equal = a.every((value, i) => value === b[i]);
    return [flag(node.o === '==' ? equal : !equal)];
  }
  const operation = node.o === '/' && isInt(node.type) ? intDivide : arithmetic[node.o!];
  const result = broadcast([a, b], operation);
  return isInt(node.type) ? result.map(Math.trunc) : result;
}

function construct(type: string, values: Lanes[]): Lanes {
  const size = widths[type];
  const flat = values.flat();
  let result: Lanes;
  if (isMatrix(type) && values.length === 1 && values[0].length === 1)
    result = Array.from({ length: size }, (_, i) =>
      i % Math.sqrt(size) === Math.floor(i / Math.sqrt(size)) ? flat[0] : 0,
    );
  else if (flat.length === 1) result = Array.from({ length: size }, () => flat[0]);
  else result = flat.slice(0, size);
  if (isInt(type)) return result.map(Math.trunc);
  if (type === 'bool' || type.startsWith('bvec')) return result.map((value) => flag(truthy(value)));
  return result;
}

function callValue(node: ExpressionNode, args: Lanes[]): Lanes {
  const reduction = reductions[node.fn!];
  if (reduction) return reduction(...args);
  const result = broadcast(args, elementwise[node.fn!]);
  return isInt(node.type) ? result.map(Math.trunc) : result;
}

function uniformValue(name: string, clock: ExpressionClock): Lanes {
  if (name === 'hostSpeed') return [clock.effectSpeed ?? -1];
  if (name === 'u_global_time') return [clock.time];
  if (name === 'u_total_time') return [clock.duration];
  if (name === 'u_frame_rate') return [clock.fps];
  return [...clock.resolution];
}

function evaluateNode(node: ExpressionNode, clock: ExpressionClock): Lanes {
  const value = (child: ExpressionNode) => evaluateNode(child, clock);
  switch (node.op) {
    case 'const':
      return constantLanes(node.value);
    case 'uniform':
      return uniformValue(node.name!, clock);
    case 'bin':
      return binaryValue(node, value(node.a!), value(node.b!));
    case 'un':
      return node.o === '!' ? [flag(!truthy(value(node.a!)[0]))] : value(node.a!).map((x) => -x);
    case 'sel':
      return truthy(value(node.c!)[0]) ? value(node.a!) : value(node.b!);
    case 'swz': {
      const source = value(node.a!);
      return node.comps!.map((index) => source[index]);
    }
    case 'ctor':
      return construct(node.type, node.args!.map(value));
    default:
      return callValue(node, node.args!.map(value));
  }
}

function constantLanes(value: unknown): Lanes {
  const lanes = Array.isArray(value) ? value : [value];
  return lanes.map((lane) => (typeof lane === 'boolean' ? flag(lane) : (lane as number)));
}

const clockNames = [
  'hostSpeed',
  'u_global_time',
  'u_total_time',
  'u_frame_rate',
  'originalResolution',
];
const own = (table: object, key: unknown) =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
function validConstant(value: unknown) {
  const lanes = Array.isArray(value) ? value : [value];
  return (
    lanes.length >= 1 &&
    lanes.length <= 16 &&
    lanes.every((lane) => typeof lane === 'boolean' || typeof lane === 'number')
  );
}
function validNode(node: ExpressionNode) {
  if (!node || typeof node !== 'object' || !own(widths, node.type)) return false;
  switch (node.op) {
    case 'const':
      return validConstant(node.value);
    case 'uniform':
      return clockNames.includes(node.name!);
    case 'bin':
      return binaryOperators.includes(node.o!) && !!node.a && !!node.b;
    case 'un':
      return (node.o === '!' || node.o === '-') && !!node.a;
    case 'sel':
      return !!node.a && !!node.b && !!node.c;
    case 'swz':
      return (
        !!node.a &&
        Array.isArray(node.comps) &&
        node.comps.length >= 1 &&
        node.comps.every((index) => Number.isInteger(index) && index >= 0 && index < 16)
      );
    case 'ctor':
      return Array.isArray(node.args) && node.args.length >= 1;
    case 'call':
      return Array.isArray(node.args) && (own(reductions, node.fn) || own(elementwise, node.fn));
    default:
      return false;
  }
}

/** Throws unless `node` is a bounded expression tree of known node kinds. */
export function validateExpression(node: unknown): asserts node is ExpressionNode {
  let count = 0;
  const visit = (value: ExpressionNode, depth: number) => {
    if (++count > maxNodes || depth > maxDepth || !validNode(value))
      throw new ExpressionError('Invalid frame expression');
    for (const child of [value.a, value.b, value.c, ...(value.args ?? [])])
      if (child !== undefined) visit(child, depth + 1);
  };
  visit(node as ExpressionNode, 0);
}

/** First lane of the expression at `clock`; NaN when the expression cannot be evaluated. */
export function evaluateExpression(node: ExpressionNode, clock: ExpressionClock) {
  try {
    return evaluateNode(node, clock)[0] ?? Number.NaN;
  } catch (error) {
    if (error instanceof ExpressionError) return Number.NaN;
    throw error;
  }
}
