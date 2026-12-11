// Interpreter values. Scalars/vectors are IR; host objects (filter data, effects, texture
// sets) are tagged records. Values chosen under a time-dependent condition merge here.
import { ScriptError } from './lexer.mjs';
import {
  bool,
  constant,
  convert,
  isConstant,
  isValueType,
  select,
  sizeOf,
  unary,
  binary,
} from './ir.mjs';

export const ir = (node) => ({ kind: 'ir', ir: node });
export const voidValue = { kind: 'void' };
export const emptyFilter = { kind: 'filter', node: { f: 'empty' } };
export const TRUE = bool(true);
export const FALSE = bool(false);
export const and = (a, b) => binary('&&', a, b);
export const not = (a) => unary('!', a);
export const or = (a, b) => binary('||', a, b);
export const isFalse = (node) => isConstant(node) && !node.value;
export const isTrue = (node) => isConstant(node) && node.value === true;

export class UnsupportedError extends ScriptError {}
export const unsupported = (reason) => new UnsupportedError(reason);

/** Default value of a declared type. Matrices start as identity, as in the host. */
export function defaultValue(type) {
  if (type.array) return { kind: 'array', items: [] };
  const name = type.name;
  if (isValueType(name)) {
    if (name.startsWith('mat')) return ir(convert(constant('float', 1), name));
    const zero = name === 'bool' || name.startsWith('bvec') ? false : 0;
    return ir(
      sizeOf(name) === 1 ? constant(name, zero) : constant(name, Array(sizeOf(name)).fill(zero)),
    );
  }
  if (name === 'FilterData') return emptyFilter;
  if (name === 'string') return { kind: 'string', v: '' };
  return { kind: 'object', name, fields: new Map() };
}

/** Converts a value assigned to a declared type (implicit numeric conversions). */
export function coerce(value, type) {
  if (!type || type.array || !isValueType(type.name)) return value;
  if (value.kind !== 'ir')
    throw unsupported(`unsupported-script:assign-${value.kind}-to-${type.name}`);
  return ir(convert(value.ir, type.name));
}

function mergeFilter(c, a, b) {
  if (a.node === b.node) return a;
  return { kind: 'filter', node: { f: 'sel', c, a: a.node, b: b.node } };
}

const isStrings = (value) => value.kind === 'string' || value.kind === 'strings';
const stringCases = (value) => (value.kind === 'strings' ? value.cases : [[TRUE, value.v]]);
/**
 * Text chosen under a run-time condition (e.g. a layout file per output aspect): ordered
 * [condition, text] cases where the first that holds applies; the last always holds.
 */
function mergeStrings(c, a, b) {
  return {
    kind: 'strings',
    cases: [...stringCases(a).map(([when, text]) => [and(c, when), text]), ...stringCases(b)],
  };
}
export { stringCases };

/** The value `a` when `c` holds, otherwise `b`. */
export function merge(c, a, b) {
  if (isTrue(c) || a === b) return a;
  if (isFalse(c)) return b;
  if (!b) return a;
  if (a.kind === 'ir' && b.kind === 'ir') return ir(select(c, a.ir, b.ir));
  if (a.kind === 'filter' && b.kind === 'filter') return mergeFilter(c, a, b);
  if (
    a.node &&
    b.node &&
    ['filter', 'mat', 'fboref'].includes(a.kind) &&
    ['filter', 'mat', 'fboref'].includes(b.kind)
  ) {
    if (a.crop || b.crop) throw unsupported('unsupported-script:time-dependent-crop');
    return { ...a, node: mergeFilter(c, a, b).node };
  }
  if (a.kind === 'channel' && b.kind === 'channel' && a.channel === b.channel)
    return { ...a, node: mergeFilter(c, a, b).node };
  if (
    a.kind === 'texframe' &&
    b.kind === 'texframe' &&
    a.definition === b.definition &&
    a.index === b.index
  )
    return { ...a, frame: select(c, a.frame, b.frame) };
  if (a.kind === 'effect' && b.kind === 'effect' && a.run === b.run) return a;
  if (a.kind === 'string' && b.kind === 'string' && a.v === b.v) return a;
  if (isStrings(a) && isStrings(b)) return mergeStrings(c, a, b);
  if (a.kind === 'array' && b.kind === 'array' && a.items.length === b.items.length)
    return { kind: 'array', items: a.items.map((item, i) => merge(c, item, b.items[i])) };
  if (a.kind === 'void' || b.kind === 'void') return a.kind === 'void' ? b : a;
  if (a.kind === b.kind && a.kind === 'object' && a.name === b.name) {
    const fields = new Map(b.fields);
    for (const [key, value] of a.fields) fields.set(key, merge(c, value, b.fields.get(key)));
    return { ...a, fields };
  }
  throw unsupported(`unsupported-script:time-dependent-${a.kind}`);
}

export function scalarOf(value, what = 'value') {
  if (value?.kind !== 'ir') throw unsupported(`unsupported-script:expected-number-for-${what}`);
  return value.ir;
}

/** A compile-time integer, e.g. an input slot or an array index. */
export function constantInt(value, what) {
  const node = scalarOf(value, what);
  if (!isConstant(node)) throw unsupported(`unsupported-script:time-dependent-${what}`);
  return Math.trunc(Array.isArray(node.value) ? node.value[0] : Number(node.value));
}
