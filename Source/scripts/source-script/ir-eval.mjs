// JavaScript evaluation of the expression IR: constant folding at translation time and
// sampling of time-dependent values (sequence frame indices, stage sizes).
import { ScriptError } from './lexer.mjs';

const width = (type) =>
  ({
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
  })[type] ?? 1;
const isInt = (type) => type === 'int' || type.startsWith('ivec');
const lanes = (value) => (Array.isArray(value) ? value : [value]);
function map(values, fn) {
  const arrays = values.map(lanes);
  const size = Math.max(...arrays.map((array) => array.length));
  const result = Array.from({ length: size }, (_, i) =>
    fn(...arrays.map((array) => array[array.length === 1 ? 0 : i])),
  );
  return values.some(Array.isArray) ? result : result[0];
}
const intDivide = (a, b) => {
  if (b === 0) throw new ScriptError('division by zero');
  return Math.trunc(a / b);
};

function keySpline(p, x) {
  const [x1, y1, x2, y2] = p;
  if (x1 === y1 && x2 === y2) return x;
  const a = (a1, a2) => 1 - 3 * a2 + 3 * a1;
  const b = (a1, a2) => 3 * a2 - 6 * a1;
  const bezier = (t, a1, a2) => ((a(a1, a2) * t + b(a1, a2)) * t + 3 * a1) * t;
  const slope = (t, a1, a2) => 3 * a(a1, a2) * t * t + 2 * b(a1, a2) * t + 3 * a1;
  let t = x;
  for (let i = 0; i < 6; i++) {
    const s = slope(t, x1, x2);
    if (s === 0) break;
    t -= (bezier(t, x1, x2) - x) / s;
  }
  return bezier(t, y1, y2);
}

const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const elementwise = {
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
const dot = (a, b) => lanes(a).reduce((sum, value, i) => sum + value * lanes(b)[i], 0);
const reductions = {
  length: (a) => Math.sqrt(dot(a, a)),
  distance: (a, b) =>
    Math.sqrt(
      dot(
        map([a, b], (x, y) => x - y),
        map([a, b], (x, y) => x - y),
      ),
    ),
  dot,
  normalize: (a) => map([a], (x) => x / Math.sqrt(dot(a, a))),
  cross: ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d],
  KeySpline: keySpline,
};

function matrixProduct(a, b, typeA, typeB) {
  const n = Math.sqrt(width(typeA.startsWith('mat') ? typeA : typeB));
  const column = (m, c) => m.slice(c * n, c * n + n);
  const row = (m, r) => Array.from({ length: n }, (_, c) => m[c * n + r]);
  if (typeA.startsWith('mat') && typeB.startsWith('mat'))
    return Array.from({ length: n * n }, (_, i) =>
      dot(row(a, i % n), column(b, Math.floor(i / n))),
    );
  if (typeA.startsWith('mat')) return Array.from({ length: n }, (_, r) => dot(row(a, r), b));
  return Array.from({ length: n }, (_, c) => dot(a, column(b, c)));
}

function binaryValue(node, a, b) {
  const { o } = node;
  const matrixMultiply =
    o === '*' && (node.a.type.startsWith('mat') || node.b.type.startsWith('mat'));
  if (matrixMultiply && width(node.a.type) > 1 && width(node.b.type) > 1)
    return matrixProduct(a, b, node.a.type, node.b.type);
  const ops = {
    '+': (x, y) => x + y,
    '-': (x, y) => x - y,
    '*': (x, y) => x * y,
    '/': isInt(node.type) ? intDivide : (x, y) => x / y,
    '%': (x, y) => x % y,
    '<': (x, y) => x < y,
    '>': (x, y) => x > y,
    '<=': (x, y) => x <= y,
    '>=': (x, y) => x >= y,
    '&&': (x, y) => x && y,
    '||': (x, y) => x || y,
  };
  if (o === '==' || o === '!=') {
    const equal = lanes(a).every((value, i) => value === lanes(b)[i]);
    return o === '==' ? equal : !equal;
  }
  if (!ops[o]) throw new ScriptError(`syntax: operator ${o}`);
  const result = map([a, b], ops[o]);
  return isInt(node.type) ? map([result], Math.trunc) : result;
}

function construct(type, values) {
  const size = width(type);
  const flat = values.flatMap(lanes);
  let result;
  if (type.startsWith('mat') && values.length === 1 && !Array.isArray(values[0])) {
    const n = Math.sqrt(size);
    result = Array.from({ length: size }, (_, i) => (i % n === Math.floor(i / n) ? flat[0] : 0));
  } else if (flat.length === 1) result = Array.from({ length: size }, () => flat[0]);
  else result = flat.slice(0, size);
  const cast = isInt(type)
    ? Math.trunc
    : type.startsWith('b') || type === 'bool'
      ? Boolean
      : Number;
  const converted = result.map((value) => cast(value === true ? 1 : value === false ? 0 : value));
  return size === 1 ? converted[0] : converted;
}

// Shared subtrees (merged branches) are evaluated once per uniform set.
const memo = new WeakMap();
/** Evaluates a node; `uniforms` supplies u_global_time, u_total_time, u_frame_rate, ... */
export function evaluate(node, uniforms) {
  if (node.op === 'const') return node.value;
  let cache = memo.get(uniforms);
  if (!cache) memo.set(uniforms, (cache = new Map()));
  if (cache.has(node)) return cache.get(node);
  const result = evaluateNode(node, uniforms);
  cache.set(node, result);
  return result;
}
function evaluateNode(node, uniforms) {
  const value = (child) => evaluate(child, uniforms);
  switch (node.op) {
    case 'const':
      return node.value;
    case 'uniform':
      if (!(node.name in uniforms)) throw new ScriptError(`unbound ${node.name}`);
      return uniforms[node.name];
    case 'bin':
      return binaryValue(node, value(node.a), value(node.b));
    case 'un':
      return node.o === '!' ? !value(node.a) : map([value(node.a)], (x) => -x);
    case 'sel':
      return value(node.c) ? value(node.a) : value(node.b);
    case 'swz': {
      const source = lanes(value(node.a));
      const picked = node.comps.map((index) => source[index]);
      return picked.length === 1 ? picked[0] : picked;
    }
    case 'ctor':
      return construct(node.type, node.args.map(value));
    case 'call': {
      const args = node.args.map(value);
      if (reductions[node.fn]) return reductions[node.fn](...args);
      const result = map(args, elementwise[node.fn]);
      return isInt(node.type) ? map([result], Math.trunc) : result;
    }
    default:
      throw new ScriptError(`ir: ${node.op}`);
  }
}
