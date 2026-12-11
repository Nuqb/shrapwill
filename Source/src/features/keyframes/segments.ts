import { boundedKeyValue } from '../preview/keyframes';
// A segment is the change between two neighbouring keys of one property: the
// "bar" in the timeline and the subject of the Keyframes panel. Segment `index`
// is the index of its first key; the first key's curve shapes the change.
import type { CurveHandles, KeyedProperty, Keyframe, Keyframes } from '../../types';
import { curveFields } from '../preview/easing';
import { reversedCurve } from './linked';
import { curveFieldsOf } from '../preview/keyframes';

/** The two keys of a segment, or undefined when the segment no longer exists. */
export function segmentKeys(keys: Keyframes | undefined, property: KeyedProperty, index: number) {
  const list = keys?.[property];
  const [from, to] = [list?.[index], list?.[index + 1]];
  return from && to ? { from, to, list: list! } : undefined;
}

function withList(
  keys: Keyframes,
  property: KeyedProperty,
  list: Keyframe[],
): Keyframes | undefined {
  const next = { ...keys, [property]: list };
  if (!list.length) delete next[property];
  return Object.values(next).some((l) => l?.length) ? next : undefined;
}

function mapKey(
  keys: Keyframes,
  property: KeyedProperty,
  index: number,
  change: (key: Keyframe) => Keyframe,
) {
  const list = (keys[property] ?? []).map((key, n) => (n === index ? change(key) : key));
  return withList(keys, property, list);
}

const withCurve = (key: Keyframe, fields: Pick<Keyframe, 'ease' | 'curve'>): Keyframe => ({
  at: key.at,
  value: key.value,
  ...curveFieldsOf(fields as Keyframe),
});

/** Gives a segment a preset curve (by name) or drawn handles. */
export function setSegmentCurve(
  keys: Keyframes,
  property: KeyedProperty,
  index: number,
  curve: Keyframe['ease'] | CurveHandles,
) {
  const fields = Array.isArray(curve) ? curveFields(curve) : { ease: curve };
  return mapKey(keys, property, index, (key) => withCurve(key, fields));
}

/** Copies a segment's curve onto every segment of the same property. */
export function applyCurveToAll(keys: Keyframes, property: KeyedProperty, index: number) {
  const source = keys[property]?.[index];
  if (!source) return keys;
  const list = (keys[property] ?? []).map((key, n, all) =>
    n < all.length - 1 ? withCurve(key, source) : key,
  );
  return withList(keys, property, list);
}

/** Swaps the start and end values and mirrors the timing, so the motion plays backwards. */
export function reverseSegment(keys: Keyframes, property: KeyedProperty, index: number) {
  const segment = segmentKeys(keys, property, index);
  if (!segment) return keys;
  const { from, to, list } = segment;
  const next = list.map((key, n) => {
    if (n === index) return withCurve({ ...key, value: to.value }, reversedCurve(key));
    return n === index + 1 ? { ...key, value: from.value } : key;
  });
  return withList(keys, property, next);
}

/**
 * Removes the change a segment makes: its end key, or the whole animation when it is
 * the only segment. `staticValue` is the value the property keeps afterwards.
 */
export function removeSegment(keys: Keyframes, property: KeyedProperty, index: number) {
  const list = keys[property] ?? [];
  if (list.length <= 2) return { keys: withList(keys, property, []), staticValue: list[0]?.value };
  return {
    keys: withList(
      keys,
      property,
      list.filter((_, n) => n !== index + 1),
    ),
  };
}

/** Sets a segment's start value, end value, start time or length (seconds), keeping key order. */
export function editSegment(
  keys: Keyframes,
  property: KeyedProperty,
  index: number,
  change: { from?: number; to?: number; start?: number; length?: number },
  frame: number,
) {
  const segment = segmentKeys(keys, property, index);
  if (!segment) return keys;
  const { from, to, list } = segment;
  const before = index > 0 ? list[index - 1].at + frame : 0;
  const after = list[index + 2] ? list[index + 2].at - frame : Infinity;
  const length = Math.max(frame, change.length ?? to.at - from.at);
  const start = Math.max(before, Math.min(after - length, change.start ?? from.at));
  const end = Math.min(after, start + length);
  const next = list.map((key, n) => {
    if (n === index)
      return { ...key, at: start, value: boundedKeyValue(property, change.from ?? key.value) };
    return n === index + 1
      ? { ...key, at: end, value: boundedKeyValue(property, change.to ?? key.value) }
      : key;
  });
  return withList(keys, property, next);
}
