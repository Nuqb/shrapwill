// Math builtins shared by the script language and GLSL. Constant arguments are
// folded in JavaScript; per-frame arguments are emitted as the GLSL builtin.
import { fail } from './source-script-parser.mjs';
import {
  constant,
  glsl,
  isNumeric,
  known,
  nominal,
  symbol,
  vectorSize,
} from './source-script-values.mjs';

const each = (f) => ({ kind: 'each', f });
const UNARY = {
  abs: each(Math.abs),
  sign: each(Math.sign),
  floor: each(Math.floor),
  ceil: each(Math.ceil),
  fract: each((x) => x - Math.floor(x)),
  sqrt: each(Math.sqrt),
  inversesqrt: each((x) => 1 / Math.sqrt(x)),
  exp: each(Math.exp),
  exp2: each((x) => 2 ** x),
  log: each(Math.log),
  log2: each(Math.log2),
  sin: each(Math.sin),
  cos: each(Math.cos),
  tan: each(Math.tan),
  asin: each(Math.asin),
  atan: each(Math.atan),
  acos: each(Math.acos),
  radians: each((x) => (x * Math.PI) / 180),
  degrees: each((x) => (x * 180) / Math.PI),
  round: each(Math.round),
  trunc: each(Math.trunc),
  sinh: each(Math.sinh),
  cosh: each(Math.cosh),
  tanh: each(Math.tanh),
};
const BINARY = {
  pow: each((x, y) => x ** y),
  mod: each((x, y) => x - y * Math.floor(x / y)),
  min: each(Math.min),
  max: each(Math.max),
  step: each((edge, x) => (x < edge ? 0 : 1)),
  atan: each(Math.atan2),
};
const TERNARY = {
  clamp: each((x, lo, hi) => Math.min(Math.max(x, lo), hi)),
  mix: each((a, b, t) => a * (1 - t) + b * t),
  smoothstep: each((e0, e1, x) => {
    const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
    return t * t * (3 - 2 * t);
  }),
};
const ALIASES = {
  fabs: 'abs',
  fabsf: 'abs',
  fmin: 'min',
  fminf: 'min',
  fmax: 'max',
  fmaxf: 'max',
  floorf: 'floor',
  ceilf: 'ceil',
  sqrtf: 'sqrt',
  powf: 'pow',
  sinf: 'sin',
  cosf: 'cos',
  tanf: 'tan',
  expf: 'exp',
  logf: 'log',
  atan2: 'atan',
  atan2f: 'atan',
  roundf: 'round',
};
const INTEGER_PRESERVING = new Set(['abs', 'sign', 'min', 'max', 'clamp']);

function apply(f, args) {
  const size = Math.max(...args.map((a) => (Array.isArray(a) ? a.length : 1)));
  if (size === 1) return f(...args.map(Number));
  return Array.from({ length: size }, (_, i) =>
    f(...args.map((a) => Number(Array.isArray(a) ? a[i] : a))),
  );
}

export const keySplineGlsl = `float hostKeySplineBezier(float t,float a1,float a2){return (((1.0-3.0*a2+3.0*a1)*t+(3.0*a2-6.0*a1))*t+3.0*a1)*t;}
float hostKeySplineSlope(float t,float a1,float a2){return 3.0*(1.0-3.0*a2+3.0*a1)*t*t+2.0*(3.0*a2-6.0*a1)*t+3.0*a1;}
float hostKeySpline(vec4 p,float x){if(p.x==p.y&&p.z==p.w)return x;float t=x;for(int i=0;i<6;++i){float s=hostKeySplineSlope(t,p.x,p.z);if(s==0.0)break;t-=(hostKeySplineBezier(t,p.x,p.z)-x)/s;}return hostKeySplineBezier(t,p.y,p.w);}
`;
function keySpline([x1, y1, x2, y2], x) {
  if (x1 === y1 && x2 === y2) return x;
  const bezier = (t, a1, a2) => (((1 - 3 * a2 + 3 * a1) * t + (3 * a2 - 6 * a1)) * t + 3 * a1) * t;
  const slope = (t, a1, a2) =>
    3 * (1 - 3 * a2 + 3 * a1) * t * t + 2 * (3 * a2 - 6 * a1) * t + 3 * a1;
  let t = x;
  for (let i = 0; i < 6; i++) {
    const s = slope(t, x1, x2);
    if (s === 0) break;
    t -= (bezier(t, x1, x2) - x) / s;
  }
  return bezier(t, y1, y2);
}

const vectorFunctions = {
  length: (a) => Math.hypot(...[a].flat()),
  distance: (a, b) => Math.hypot(...[a].flat().map((v, i) => v - [b].flat()[i])),
  dot: (a, b) => [a].flat().reduce((sum, v, i) => sum + v * [b].flat()[i], 0),
};

export function mathBuiltin(name, args) {
  const glslName = ALIASES[name] ?? name;
  if (name === 'fmod' || name === 'fmodf') {
    const [a, b] = args;
    if (known(a) && known(b)) return constant(a.c % b.c, 'float');
    return symbol(`${glsl(a)}-${glsl(b)}*trunc(${glsl(a)}/${glsl(b)})`, 'float');
  }
  if (glslName === 'KeySpline') {
    const [p, t] = args;
    if (!isNumeric(p) || vectorSize(p.t) !== 4) fail('KeySpline control points');
    if (known(p) && known(t)) return constant(keySpline(p.c, Number(t.c)), 'float');
    return symbol(`hostKeySpline(${glsl(p)},${glsl(t)})`, 'float');
  }
  if (glslName in vectorFunctions) {
    if (args.every(known)) return constant(vectorFunctions[glslName](...args.map((a) => a.c)));
    return symbol(`${glslName}(${args.map(glsl).join(',')})`, 'float');
  }
  if (glslName === 'normalize') {
    const [a] = args;
    if (known(a)) {
      const length = Math.hypot(...a.c);
      return constant(
        a.c.map((v) => v / length),
        a.t.replace(/^i/, ''),
      );
    }
    return symbol(`normalize(${glsl(a)})`, a.t.replace(/^i/, ''));
  }
  const table =
    args.length === 1 ? UNARY : args.length === 2 ? BINARY : args.length === 3 ? TERNARY : {};
  const entry = table[glslName];
  if (!entry) return undefined;
  if (!args.every(isNumeric)) fail(`${name} argument`);
  const size = Math.max(...args.map((a) => vectorSize(a.t)));
  const integer =
    INTEGER_PRESERVING.has(glslName) && args.every((a) => a.t === 'int' || /^ivec/.test(a.t));
  const type = size > 1 ? (integer ? 'ivec' : 'vec') + size : integer ? 'int' : 'float';
  if (args.every(known))
    return constant(
      apply(
        entry.f,
        args.map((a) => a.c),
      ),
      type,
    );
  const nominals = args.map(nominal);
  const n = nominals.every((v) => v !== undefined) ? apply(entry.f, nominals) : undefined;
  return symbol(`${glslName}(${args.map(glsl).join(',')})`, type, { n });
}

export function isMathBuiltin(name) {
  const glslName = ALIASES[name] ?? name;
  return (
    glslName in UNARY ||
    glslName in BINARY ||
    glslName in TERNARY ||
    glslName in vectorFunctions ||
    ['normalize', 'fmod', 'fmodf', 'KeySpline'].includes(name)
  );
}

// float(...), int(...), vec3(...), ivec2(...) and friends.
export function construct(type, args) {
  const size = vectorSize(type);
  const base = type;
  if (size === 1) fail(`constructor ${type}`);
  if (!args.length) return constant(Array(size).fill(0), base);
  if (!args.every(isNumeric)) fail(`${type} argument`);
  if (args.every(known)) {
    let flat = args.flatMap((a) => (Array.isArray(a.c) ? a.c : [a.c])).map(Number);
    if (flat.length === 1) flat = Array(size).fill(flat[0]);
    if (flat.length < size) fail(`${type} needs ${size} components`);
    flat = flat.slice(0, size);
    return constant(/^ivec/.test(type) ? flat.map(Math.trunc) : flat, base);
  }
  const nominals = args.map(nominal);
  let n;
  if (nominals.every((v) => v !== undefined)) {
    n = nominals.flatMap((v) => (Array.isArray(v) ? v : [v])).map(Number);
    n = n.length === 1 ? Array(size).fill(n[0]) : n.slice(0, size);
  }
  // Scalar components are kept so later swizzles retain size relations.
  const parts = args.length === size && args.every((a) => vectorSize(a.t) === 1) ? args : undefined;
  return symbol(`vec${size}(${args.map(glsl).join(',')})`, base, { n, parts });
}
