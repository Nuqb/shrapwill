// Timeline keyframe edits. A row of diamonds shows one diamond per frame that
// holds keys for any of its properties, so each edit here acts on every key at
// that frame together, matching how the diamonds are drawn. A video clip with
// sound draws two rows, picture and audio; pass a row's keys (`rowKeys`) to an
// edit and put the result back with `replaceRow` so the other row is untouched.
import type { Clip, Keyframe, KeyedProperty, Keyframes } from '../../types';
import { keyedProperties } from '../preview/keyframes';

type Entry = [KeyedProperty, Keyframe[] | undefined];

const entries = (keys: Keyframes) => Object.entries(keys) as Entry[];
const frameOf = (key: Keyframe, fps: number) => Math.round(key.at * fps);

/** Which keys a row of diamonds shows: all of them, or only a clip's picture or sound. */
export type KeyframeRow = 'all' | 'picture' | 'audio';

/** Properties drawn in the audio row, under the picture, on a video clip with sound. */
const audioProperties: readonly KeyedProperty[] = ['gainDb'];

/** The picture or audio row a property's keys belong to. */
export const rowOf = (property: KeyedProperty): KeyframeRow =>
  audioProperties.includes(property) ? 'audio' : 'picture';

const inRow = (property: KeyedProperty, row: KeyframeRow) =>
  row === 'all' || rowOf(property) === row;

/** The part of `keys` a row shows. */
export function rowKeys(keys: Keyframes, row: KeyframeRow): Keyframes {
  if (row === 'all') return keys;
  return Object.fromEntries(entries(keys).filter(([property]) => inRow(property, row)));
}

/** `keys` with the row's part replaced by `changed`; undefined when no keys remain. */
export function replaceRow(
  keys: Keyframes,
  row: KeyframeRow,
  changed: Keyframes | undefined,
): Keyframes | undefined {
  if (row === 'all') return changed;
  const next = { ...rowKeys(keys, row === 'audio' ? 'picture' : 'audio'), ...changed };
  return Object.keys(next).length ? next : undefined;
}

/** Clip-local frames holding at least one key in `row`, sorted, within the clip. */
export function keyframeFrames(clip: Clip, fps: number, row: KeyframeRow = 'all'): number[] {
  const keys = clip.props.keyframes && rowKeys(clip.props.keyframes, row);
  if (!keys) return [];
  const frames = new Set(
    entries(keys).flatMap(([, list]) => (list ?? []).map((k) => frameOf(k, fps))),
  );
  return [...frames].filter((f) => f >= 0 && f <= clip.duration).sort((a, b) => a - b);
}

function mapLists(
  keys: Keyframes,
  change: (list: Keyframe[]) => Keyframe[],
): Keyframes | undefined {
  const next: Keyframes = {};
  for (const [property, list] of entries(keys)) {
    const changed = change(list ?? []);
    if (changed.length) next[property] = changed;
  }
  return Object.keys(next).length ? next : undefined;
}

/**
 * Moves every key at `from` to `to`. Keys already at `to` are replaced, as
 * dropping one keyframe onto another does in other editors.
 */
export function moveKeyframes(
  keys: Keyframes,
  from: number,
  to: number,
  fps: number,
): Keyframes | undefined {
  if (from === to) return keys;
  return mapLists(keys, (list) => {
    const moving = list.filter((k) => frameOf(k, fps) === from);
    if (!moving.length) return list;
    const staying = list.filter((k) => {
      const frame = frameOf(k, fps);
      return frame !== from && frame !== to;
    });
    return [...staying, ...moving.map((k) => ({ ...k, at: to / fps }))].sort((a, b) => a.at - b.at);
  });
}

/** Removes every key at `frame`; returns undefined when no keys remain. */
export function removeKeyframes(
  keys: Keyframes,
  frame: number,
  fps: number,
): Keyframes | undefined {
  return mapLists(keys, (list) => list.filter((k) => frameOf(k, fps) !== frame));
}

/** Interpolation from the keys at `frame` toward the next key. */
export function setKeyframeEase(
  keys: Keyframes,
  frame: number,
  fps: number,
  ease: Keyframe['ease'],
): Keyframes | undefined {
  return mapLists(keys, (list) =>
    list.map((k) =>
      frameOf(k, fps) === frame ? { at: k.at, value: k.value, ...(ease ? { ease } : {}) } : k,
    ),
  );
}

/** The interpolation shared by the keys at `frame`, or undefined when they differ. */
export function keyframeEase(
  keys: Keyframes,
  frame: number,
  fps: number,
): Keyframe['ease'] | undefined {
  const eases = new Set(
    entries(keys).flatMap(([, list]) =>
      (list ?? []).filter((k) => frameOf(k, fps) === frame).map((k) => k.ease || ''),
    ),
  );
  return eases.size === 1 ? [...eases][0] : undefined;
}

/**
 * The key the Keyframes panel should open for the diamond at `frame`: the first
 * property whose key here starts a change, or else the first keyed here at all.
 */
export function keyframeFocusAt(
  keys: Keyframes,
  frame: number,
  fps: number,
): { property: KeyedProperty; index: number } | undefined {
  const keyed = keyedProperties
    .map((property) => {
      const list = keys[property] ?? [];
      return { property, index: list.findIndex((k) => frameOf(k, fps) === frame), list };
    })
    .filter((entry) => entry.index >= 0);
  const found = keyed.find((entry) => entry.index < entry.list.length - 1) ?? keyed[0];
  return found && { property: found.property, index: found.index };
}
