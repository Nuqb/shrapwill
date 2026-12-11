// Changes of different properties that start and end at the same moments (what the
// Transform ◆ makes) behave as one motion: they move, retime and take curves together.
import type { KeyedProperty, Keyframe, KeyframeEase, Keyframes } from '../../types';
import { keyedProperties, valueAt } from '../preview/keyframes';
import { curveFields, curveOf, mirroredHandles } from '../preview/easing';

/** One change: `index` is its first key. */
export type SegmentRef = { property: KeyedProperty; index: number };

const SAME = 1e-4;
const near = (a: number, b: number) => Math.abs(a - b) < SAME;

/** The change itself first, then every other property's change over the same span. */
export function linkedSegments(
  keys: Keyframes | undefined,
  property: KeyedProperty,
  index: number,
): SegmentRef[] {
  const list = keys?.[property];
  const [from, to] = [list?.[index], list?.[index + 1]];
  if (!from || !to) return [];
  const others = keyedProperties.flatMap((other): SegmentRef[] => {
    if (other === property) return [];
    const at = (keys?.[other] ?? []).findIndex(
      (key, n, all) => near(key.at, from.at) && !!all[n + 1] && near(all[n + 1].at, to.at),
    );
    return at >= 0 ? [{ property: other, index: at }] : [];
  });
  return [{ property, index }, ...others];
}

/** The key itself first, then every other property's key at the same moment. */
export function linkedKeys(keys: Keyframes | undefined, property: KeyedProperty, index: number) {
  const at = keys?.[property]?.[index]?.at;
  if (at === undefined) return [];
  return [
    { property, index },
    ...keyedProperties.flatMap((other): SegmentRef[] => {
      if (other === property) return [];
      const found = (keys?.[other] ?? []).findIndex((key) => near(key.at, at));
      return found >= 0 ? [{ property: other, index: found }] : [];
    }),
  ];
}

/** Every change of every property on a clip gets `ease`; each property's last key has none. */
export function setClipCurve(keys: Keyframes, ease: KeyframeEase): Keyframes {
  const next: Keyframes = { ...keys };
  for (const property of keyedProperties) {
    const list = keys[property];
    if (!list?.length) continue;
    next[property] = list.map((key, n) =>
      n < list.length - 1 && ease
        ? { at: key.at, value: key.value, ease }
        : { at: key.at, value: key.value },
    );
  }
  return next;
}

/** The curve every change on the clip shares, 'mixed' when they differ, null without changes. */
export function clipCurve(keys: Keyframes | undefined): KeyframeEase | 'mixed' | null {
  const names = keyedProperties.flatMap((property) =>
    (keys?.[property] ?? [])
      .slice(0, -1)
      .map((key) => (key.ease === 'custom' ? 'custom' : (key.ease ?? ''))),
  );
  if (!names.length) return null;
  return names.every((name) => name === names[0]) ? (names[0] as KeyframeEase) : 'mixed';
}

const mirroredShapes: Partial<Record<KeyframeEase, KeyframeEase>> = {
  bounceOut: 'bounceIn',
  bounceIn: 'bounceOut',
  elasticOut: 'elasticIn',
  elasticIn: 'elasticOut',
};

/** The curve that plays a change backwards: ease in becomes ease out, a bounce lands first. */
export function reversedCurve(key: Keyframe): Pick<Keyframe, 'ease' | 'curve'> {
  const curve = curveOf(key);
  if (curve.handles) {
    const fields = curveFields(mirroredHandles(curve.handles));
    return fields.ease ? fields : {};
  }
  const ease = mirroredShapes[curve.id] ?? curve.id;
  return ease ? { ease } : {};
}

/**
 * Where the reverse of a change can go when it starts at `start` (seconds): never
 * before the change ends, inside the clip, and with no other keys of the same
 * properties in the way. `start` and `end` are what will be written.
 */
export function reversePlacement(
  keys: Keyframes | undefined,
  refs: SegmentRef[],
  start: number,
  clipLength: number,
) {
  const first = refs[0] && keys?.[refs[0].property];
  const [from, to] = [first?.[refs[0].index], first?.[refs[0].index + 1]];
  if (!from || !to) return { start, end: start, ok: false };
  const at = Math.max(start, to.at);
  const end = at + (to.at - from.at);
  const blocked = refs.some(({ property }) =>
    (keys?.[property] ?? []).some((key) => key.at > at + SAME && key.at < end + SAME),
  );
  return { start: at, end, ok: !blocked && end <= clipLength + SAME };
}

/** Adds the reverse of each change: from its end value back to its start value, at `start`. */
export function addReverse(keys: Keyframes, refs: SegmentRef[], start: number): Keyframes {
  const next: Keyframes = { ...keys };
  for (const { property, index } of refs) {
    const list = keys[property] ?? [];
    const [from, to] = [list[index], list[index + 1]];
    if (!from || !to) continue;
    const end = start + (to.at - from.at);
    const begin: Keyframe = {
      at: start,
      value: valueAt(list, start) ?? to.value,
      ...reversedCurve(from),
    };
    const kept = list.filter((key) => !near(key.at, start) && !near(key.at, end));
    next[property] = [...kept, begin, { at: end, value: from.value }].sort((a, b) => a.at - b.at);
  }
  return next;
}
