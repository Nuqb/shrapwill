// Typed scalar/vector expression IR used for host-script values. Nodes are immutable;
// constant subtrees fold eagerly so most host logic disappears before GLSL is emitted.
import { evaluate } from './ir-eval.mjs';
import { ScriptError } from './lexer.mjs';

export const vectorTypes = {
  float: ['float', 1],
  int: ['int', 1],
  bool: ['bool', 1],
  vec2: ['float', 2],
  vec3: ['float', 3],
  vec4: ['float', 4],
  ivec2: ['int', 2],
  ivec3: ['int', 3],
  ivec4: ['int', 4],
  bvec2: ['bool', 2],
  bvec3: ['bool', 3],
  bvec4: ['bool', 4],
  mat2: ['float', 4],
  mat3: ['float', 9],
  mat4: ['float', 16],
};
export const isValueType = (type) => type in vectorTypes;
export const baseOf = (type) => vectorTypes[type][0];
export const sizeOf = (type) => vectorTypes[type][1];
const isMatrix = (type) => type.startsWith('mat');
export function typeFor(base, size) {
  if (size === 1) return base;
  return { float: 'vec', int: 'ivec', bool: 'bvec' }[base] + size;
}

export const constant = (type, value) => ({ op: 'const', type, value });
export const float = (value) => constant('float', value);
export const int = (value) => constant('int', Math.trunc(value));
export const bool = (value) => constant('bool', Boolean(value));
export const uniform = (name, type = 'float') => ({ op: 'uniform', name, type });
export const isConstant = (node) => node.op === 'const';

function fold(node) {
  const children = [node.a, node.b, node.c, ...(node.args ?? [])].filter(Boolean);
  if (!children.every(isConstant)) return node;
  try {
    return constant(node.type, evaluate(node, {}));
  } catch {
    return node; // e.g. a division by zero on a branch that never runs
  }
}

/** Converts between scalar/vector types the way the host script does implicitly. */
export function convert(node, type) {
  if (node.type === type) return node;
  if (!isValueType(node.type)) throw new ScriptError(`type: cannot convert ${node.type}`);
  const args =
    node.frames && type === 'int' ? [call('floor', [binary('+', node, float(0.5))])] : [node];
  const result = fold({ op: 'ctor', type, args });
  // Frame counts keep their seconds form so frames / frame rate stays exact.
  return node.seconds && result.op !== 'const'
    ? { ...result, frames: true, seconds: node.seconds }
    : result;
}

function arithmeticType(op, a, b) {
  const [baseA, sizeA] = vectorTypes[a.type];
  const [baseB, sizeB] = vectorTypes[b.type];
  const base = baseA === 'float' || baseB === 'float' ? 'float' : 'int';
  if (isMatrix(a.type) || isMatrix(b.type)) {
    if (op !== '*' && a.type !== b.type) throw new ScriptError('type: matrix arithmetic');
    const matrix = isMatrix(a.type) ? a.type : b.type;
    if (isMatrix(a.type) && isMatrix(b.type)) return { a: a.type, b: b.type, type: matrix };
    const vector = isMatrix(a.type) ? b : a;
    const result = sizeOf(vector.type) === 1 ? matrix : vector.type;
    return {
      a: isMatrix(a.type) ? a.type : typeFor('float', sizeA),
      b: isMatrix(b.type) ? b.type : typeFor('float', sizeB),
      type: result,
    };
  }
  if (sizeA !== sizeB && sizeA !== 1 && sizeB !== 1)
    throw new ScriptError('type: vector size mismatch');
  return {
    a: typeFor(base, sizeA),
    b: typeFor(base, sizeB),
    type: typeFor(base, Math.max(sizeA, sizeB)),
  };
}

/** Builds a typed binary operation, promoting int operands to float as the host does. */
export function binary(op, a, b) {
  if (['&&', '||', '^^'].includes(op)) return logical(op, convert(a, 'bool'), convert(b, 'bool'));
  if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
    const types = arithmeticType('+', a, b);
    if (sizeOf(types.type) !== 1 && !['==', '!='].includes(op))
      throw new ScriptError('type: vector comparison');
    return fold({
      op: 'bin',
      o: op,
      a: convert(a, types.a === types.b ? types.a : types.type),
      b: convert(b, types.a === types.b ? types.b : types.type),
      type: 'bool',
    });
  }
  if (op === '%' && (baseOf(a.type) === 'float' || baseOf(b.type) === 'float')) {
    const types = arithmeticType('+', a, b);
    return call('mod', [
      convert(a, types.type),
      convert(b, sizeOf(b.type) === 1 ? 'float' : types.type),
    ]);
  }
  const types = arithmeticType(op, a, b);
  return simplify({
    op: 'bin',
    o: op,
    a: convert(a, types.a),
    b: convert(b, types.b),
    type: types.type,
  });
}

function logical(op, a, b) {
  if (isConstant(a)) {
    if (op === '&&') return a.value ? b : a;
    if (op === '||') return a.value ? a : b;
  }
  if (isConstant(b)) {
    if (op === '&&' && b.value) return a;
    if (op === '||' && !b.value) return a;
  }
  return fold({ op: 'bin', o: op, a, b, type: 'bool' });
}

function simplify(node) {
  const folded = fold(node);
  if (folded !== node) return folded;
  const { o, a, b } = node;
  const scalarB = isConstant(b) && sizeOf(b.type) === 1;
  if (scalarB && b.value === 1 && (o === '*' || o === '/') && a.type === node.type) return a;
  if (scalarB && b.value === 0 && (o === '+' || o === '-') && a.type === node.type) return a;
  // float(GetCurrentTime()) / GetFrameRate() is the clip time in seconds.
  if (o === '/' && a.seconds && b.op === 'uniform' && b.name === 'u_frame_rate') return a.seconds;
  return node;
}

export function unary(op, a) {
  if (op === '!') return fold({ op: 'un', o: '!', a: convert(a, 'bool'), type: 'bool' });
  if (op === '+') return a;
  if (op === '-') return fold({ op: 'un', o: '-', a, type: a.type });
  throw new ScriptError(`syntax: unary ${op}`);
}

/** Selects `a` when `c` holds; folds constant conditions and equal branches. */
export function select(c, a, b) {
  const condition = convert(c, 'bool');
  if (isConstant(condition)) return condition.value ? a : b;
  if (a === b) return a;
  if (
    isConstant(a) &&
    isConstant(b) &&
    a.type === b.type &&
    JSON.stringify(a.value) === JSON.stringify(b.value)
  )
    return a;
  if (a.type !== b.type) {
    const types = arithmeticType('+', a, b);
    return select(condition, convert(a, types.type), convert(b, types.type));
  }
  return fold({ op: 'sel', c: condition, a, b, type: a.type });
}

export function swizzle(a, components) {
  const [base, size] = vectorTypes[a.type];
  const index = (letter) => 'xyzwrgbastpq'.indexOf(letter) % 4;
  if ([...components].some((letter) => index(letter) < 0 || index(letter) >= size))
    throw new ScriptError(`type: swizzle .${components}`);
  return fold({
    op: 'swz',
    a,
    comps: [...components].map(index),
    type: typeFor(base, components.length),
  });
}

export function construct(type, args) {
  if (args.length === 1 && args[0].type === type) return args[0];
  return fold({ op: 'ctor', type, args });
}

/** Result types of the GLSL built-ins the host scripts use. */
const builtins = {
  genType: [
    'abs',
    'sign',
    'floor',
    'ceil',
    'fract',
    'sin',
    'cos',
    'tan',
    'asin',
    'acos',
    'atan',
    'exp',
    'log',
    'exp2',
    'log2',
    'sqrt',
    'inversesqrt',
    'radians',
    'degrees',
    'mod',
    'min',
    'max',
    'clamp',
    'mix',
    'step',
    'smoothstep',
    'pow',
    'round',
    'trunc',
    'normalize',
  ],
  scalar: ['length', 'distance', 'dot'],
};
export function call(fn, args) {
  if (fn === 'KeySpline') {
    return fold({
      op: 'call',
      fn,
      args: [convert(args[0], 'vec4'), convert(args[1], 'float')],
      type: 'float',
    });
  }
  if (fn === 'cross') return fold({ op: 'call', fn, args, type: 'vec3' });
  const intSafe = ['abs', 'sign', 'min', 'max', 'clamp'];
  let typed = args;
  const widest = args.reduce(
    (best, arg) => (sizeOf(arg.type) > sizeOf(best.type) ? arg : best),
    args[0],
  );
  const allInt = args.every((arg) => baseOf(arg.type) === 'int');
  if (!(allInt && intSafe.includes(fn)))
    typed = args.map((arg) => convert(arg, typeFor('float', sizeOf(arg.type))));
  if (builtins.scalar.includes(fn)) return fold({ op: 'call', fn, args: typed, type: 'float' });
  if (!builtins.genType.includes(fn)) throw new ScriptError(`requires-host-api:${fn}`);
  const type = allInt && intSafe.includes(fn) ? widest.type : typeFor('float', sizeOf(widest.type));
  if (fn === 'mix' && typed[2] && baseOf(args[2].type) === 'bool')
    throw new ScriptError('type: boolean mix');
  return fold({ op: 'call', fn, args: typed, type });
}
