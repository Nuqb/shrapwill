// Values seen by the offline script compiler. A value is either a constant (`c`),
// or a GLSL expression (`e`) evaluated per frame inside a render stage. Values
// derived from the output size also carry a nominal landscape value (`n`) so the
// stage graph can be laid out; `size` stages flip for portrait output.
import { fail } from './source-script-parser.mjs';

export const NOMINAL = [1920, 1080];
const SCALAR = new Set(['int', 'float', 'bool']);
export const isNumeric = (v) => v && (SCALAR.has(v.t) || /^[iub]?vec[234]$/.test(v.t));
export const vectorSize = (t) => Number(t.match(/vec([234])$/)?.[1] ?? 1);
const isIntType = (t) => t === 'int' || /^ivec/.test(t);

export const constant = (c, t) => ({ t: t ?? (typeof c === 'boolean' ? 'bool' : 'float'), c });
// Long per-frame expressions become GLSL helper functions, so a value used in
// several places is written once instead of being repeated textually.
const INLINE_LIMIT = 240;
const MAX_HELPERS = 400;
let helpers = [];
export const resetHelpers = () => {
  helpers = [];
};
const glslType = (t) =>
  t === 'bool' ? 'bool' : `${vectorSize(t) > 1 ? `vec${vectorSize(t)}` : 'float'}`;
export const symbol = (e, t = 'float', extra = {}) => {
  if (e.length > INLINE_LIMIT) {
    if (helpers.length >= MAX_HELPERS) fail('expression-too-large');
    const name = `hostValue${helpers.length}`;
    helpers.push({ name, text: `${glslType(t)} ${name}(){return ${e};}` });
    e = `${name}()`;
  }
  return { t, e, ...extra };
};
/** Helper definitions referenced (directly or indirectly) by `text`, in dependency order. */
export function helperDefinitions(text) {
  const needed = new Set();
  const visit = (source) => {
    for (const match of source.matchAll(/\bhostValue(\d+)\(\)/g)) {
      const index = Number(match[1]);
      if (needed.has(index)) continue;
      needed.add(index);
      visit(helpers[index].text);
    }
  };
  visit(text);
  return [...needed]
    .sort((a, b) => a - b)
    .map((index) => helpers[index].text)
    .join('\n');
}
export const known = (v) => v?.c !== undefined;
export const nominal = (v) => (v?.c !== undefined ? v.c : v?.n);

export function literal(c) {
  if (typeof c === 'boolean') return c ? 'true' : 'false';
  if (Array.isArray(c)) return `vec${c.length}(${c.map(literal).join(',')})`;
  if (!Number.isFinite(c)) fail('non-finite constant');
  if (Number.isInteger(c)) return `${c}.0`;
  const text = String(c);
  return /e/.test(text) && !/\./.test(text) ? text.replace(/^(-?\d+)e/, '$1.0e') : text;
}
// GLSL text for a value in the float-based expression domain used by stages.
export function glsl(v) {
  if (!isNumeric(v)) fail(`value:${v?.t ?? 'undefined'} in expression`);
  if (known(v)) return literal(v.c);
  return `(${v.e})`;
}
export function condition(v) {
  if (v.t === 'bool') return glsl(v);
  if (vectorSize(v.t) !== 1) fail('vector condition');
  return `(${glsl(v)}!=0.0)`;
}
export function truth(v) {
  const c = nominal(v);
  if (c === undefined) return undefined;
  return Array.isArray(c) ? c.some(Boolean) : Boolean(c);
}

const elementwise = (a, b, f) => {
  if (Array.isArray(a) || Array.isArray(b)) {
    const n = Array.isArray(a) ? a.length : b.length;
    return Array.from({ length: n }, (_, i) =>
      f(Array.isArray(a) ? a[i] : a, Array.isArray(b) ? b[i] : b),
    );
  }
  return f(a, b);
};
const resultType = (a, b) => {
  const size = Math.max(vectorSize(a.t), vectorSize(b.t));
  const integer = isIntType(a.t) && isIntType(b.t);
  if (size > 1) return (integer ? 'ivec' : 'vec') + size;
  return integer ? 'int' : 'float';
};
const ARITHMETIC = {
  '+': (x, y) => x + y,
  '-': (x, y) => x - y,
  '*': (x, y) => x * y,
  '/': (x, y) => x / y,
};
const COMPARE = {
  '<': (x, y) => x < y,
  '>': (x, y) => x > y,
  '<=': (x, y) => x <= y,
  '>=': (x, y) => x >= y,
  '==': (x, y) => x === y,
  '!=': (x, y) => x !== y,
};
function compute(op, a, b, integer) {
  if (op in ARITHMETIC) {
    return elementwise(a, b, (x, y) => {
      if (op === '/' && integer) {
        if (y === 0) fail('integer division by zero');
        return Math.trunc(x / y);
      }
      return ARITHMETIC[op](x, y);
    });
  }
  if (op === '%') return elementwise(a, b, (x, y) => (y === 0 ? fail('modulo by zero') : x % y));
  if (op in COMPARE) {
    if (Array.isArray(a) || Array.isArray(b)) {
      const values = elementwise(a, b, COMPARE[op]);
      return op === '!=' ? values.some(Boolean) : values.every(Boolean);
    }
    return COMPARE[op](x(a), x(b));
  }
  if (op === '&&') return Boolean(a) && Boolean(b);
  if (op === '||') return Boolean(a) || Boolean(b);
  if (op === '&') return a & b;
  if (op === '|') return a | b;
  if (op === '^') return a ^ b;
  if (op === '<<') return a << b;
  if (op === '>>') return a >> b;
  fail(`operator ${op}`);
}
const x = (value) => (typeof value === 'boolean' ? Number(value) : value);

// Output-size relations let a Running(effect, ..., w, h) call become a scale stage.
function geometry(op, a, b) {
  const g = a.g ?? b.g;
  if (!g || (a.g && b.g)) return undefined;
  const other = a.g ? b : a;
  if (!known(other) || typeof other.c !== 'number') return undefined;
  if (op === '*') return { axis: g.axis, k: g.k * other.c };
  if (op === '/' && a.g) return { axis: g.axis, k: g.k / other.c };
  return undefined;
}

export function binary(op, a, b) {
  if (!isNumeric(a) || !isNumeric(b)) {
    if ((op === '==' || op === '!=') && a?.t === b?.t && a?.ref && b?.ref)
      return constant((JSON.stringify(a.ref) === JSON.stringify(b.ref)) === (op === '=='));
    fail(`operator ${op} on ${a?.t}/${b?.t}`);
  }
  const logical = op === '&&' || op === '||';
  const comparison = op in COMPARE;
  const type = logical || comparison ? 'bool' : resultType(a, b);
  const integer = isIntType(a.t) && isIntType(b.t);
  if (known(a) && known(b)) return constant(compute(op, a.c, b.c, integer), type);
  const na = nominal(a),
    nb = nominal(b);
  const n = na !== undefined && nb !== undefined ? compute(op, na, nb, integer) : undefined;
  let e;
  if (logical) e = `${condition(a)}${op}${condition(b)}`;
  else if (comparison) {
    if (vectorSize(a.t) > 1 || vectorSize(b.t) > 1) {
      if (op !== '==' && op !== '!=') fail('vector comparison');
      e = `${op === '!=' ? '!' : ''}all(equal(${glsl(a)},${glsl(b)}))`;
    } else e = `${glsl(a)}${op}${glsl(b)}`;
  } else if (op === '/' && integer) e = `trunc(${glsl(a)}/${glsl(b)})`;
  else if (op === '%') {
    if (!integer) fail('float modulo operator');
    e = `(${glsl(a)}-${glsl(b)}*trunc(${glsl(a)}/${glsl(b)}))`;
  } else if (op in ARITHMETIC) e = `${glsl(a)}${op}${glsl(b)}`;
  else fail(`symbolic operator ${op}`);
  return symbol(e, type, { n, g: geometry(op, a, b) });
}

export function unary(op, a) {
  if (!isNumeric(a)) fail(`unary ${op} on ${a?.t}`);
  if (op === '+') return a;
  if (known(a)) {
    if (op === '-') return constant(Array.isArray(a.c) ? a.c.map((v) => -v) : -a.c, a.t);
    if (op === '!') return constant(!truth(a), 'bool');
    if (op === '~') return constant(~a.c, a.t);
  }
  const n = nominal(a);
  if (op === '-')
    return symbol(`-${glsl(a)}`, a.t, {
      n: n === undefined ? undefined : Array.isArray(n) ? n.map((v) => -v) : -n,
    });
  if (op === '!') return symbol(`!${condition(a)}`, 'bool', { n: n === undefined ? n : !n });
  fail(`symbolic unary ${op}`);
}

export function select(cond, a, b) {
  if (JSON.stringify(a) === JSON.stringify(b)) return a;
  if (!isNumeric(a) || !isNumeric(b)) fail(`branch-dependent ${a?.t ?? 'value'}`);
  if (vectorSize(a.t) !== vectorSize(b.t)) fail('branch-dependent vector size');
  const type = a.t === b.t ? a.t : resultType(a, b);
  if (a.t === 'bool' || b.t === 'bool') {
    if (a.t !== b.t) fail('branch-dependent bool');
    return symbol(`${cond}?${glsl(a)}:${glsl(b)}`, 'bool');
  }
  return symbol(`${cond}?${glsl(a)}:${glsl(b)}`, type);
}

// Converts a value to the declared type of a shader parameter.
export function parameterText(v, type) {
  if (!isNumeric(v)) fail(`parameter value ${v?.t}`);
  const size = vectorSize(type ?? v.t);
  if (size > 1) {
    if (vectorSize(v.t) !== size) {
      if (vectorSize(v.t) !== 1) fail('parameter vector size');
      return `vec${size}(${glsl(v)})`;
    }
    return known(v) ? literal(v.c.map(Number)) : `vec${size}${glsl(v)}`;
  }
  if (vectorSize(v.t) !== 1) fail('vector parameter for scalar');
  if (type === 'int') return known(v) ? String(Math.trunc(x(v.c))) : `int(${glsl(v)})`;
  if (type === 'bool') return known(v) ? String(Boolean(v.c)) : condition(v);
  return known(v) ? literal(x(v.c)) : `float(${v.t === 'bool' ? `${glsl(v)}?1.0:0.0` : glsl(v)})`;
}

export function convert(v, type) {
  if (!isNumeric(v)) fail(`convert ${v?.t} to ${type}`);
  if (type === 'float' || type === 'double') {
    if (vectorSize(v.t) > 1) fail('vector to float');
    return known(v)
      ? constant(x(v.c), 'float')
      : { ...v, t: 'float', e: v.t === 'bool' ? `(${glsl(v)}?1.0:0.0)` : v.e };
  }
  if (['int', 'uint', 'long', 'short', 'char', 'size_t'].includes(type)) {
    if (vectorSize(v.t) > 1) fail('vector to int');
    if (known(v)) return constant(Math.trunc(x(v.c)), 'int');
    const n = nominal(v);
    return symbol(v.t === 'bool' ? `(${glsl(v)}?1.0:0.0)` : `trunc(${glsl(v)})`, 'int', {
      n: n === undefined ? n : Math.trunc(x(n)),
      g: v.g,
    });
  }
  if (type === 'bool') return known(v) ? constant(truth(v), 'bool') : symbol(condition(v), 'bool');
  fail(`conversion to ${type}`);
}
