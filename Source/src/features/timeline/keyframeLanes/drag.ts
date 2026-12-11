// Dragging keys in the keyframe rows. Times are clip-local seconds snapped to whole
// frames; a key never passes its neighbours and stays inside the clip.
import type { Keyframe } from '../../../types';

const snap = (at: number, fps: number) => Math.round(at * fps) / fps;

/** Room for key `index` between its neighbours (one frame apart) and the clip ends. */
function bounds(list: Keyframe[], index: number, fps: number, length: number) {
  const frame = 1 / fps;
  return {
    min: index > 0 ? list[index - 1].at + frame : 0,
    max: index < list.length - 1 ? list[index + 1].at - frame : length,
  };
}

/** Moves one key in time and, when `value` is given, changes its value. */
export function moveKey(
  list: Keyframe[],
  index: number,
  change: { at: number; value?: number },
  clip: { fps: number; length: number },
): Keyframe[] {
  const { min, max } = bounds(list, index, clip.fps, clip.length);
  const at = Math.max(min, Math.min(max, snap(change.at, clip.fps)));
  return list.map((key, n) =>
    n === index ? { ...key, at, value: change.value ?? key.value } : key,
  );
}

/** Moves both keys of segment `index` by `delta` seconds, keeping its length. */
export function moveSegment(
  list: Keyframe[],
  index: number,
  delta: number,
  clip: { fps: number; length: number },
): Keyframe[] {
  const [from, to] = [list[index], list[index + 1]];
  if (!from || !to) return list;
  const lowest = bounds(list, index, clip.fps, clip.length).min;
  const highest = bounds(list, index + 1, clip.fps, clip.length).max;
  const shift = Math.max(lowest - from.at, Math.min(highest - to.at, snap(delta, clip.fps)));
  return list.map((key, n) =>
    n === index || n === index + 1 ? { ...key, at: key.at + shift } : key,
  );
}

/** What a press on a keyframe row grabbed. */
export type LaneDrag =
  | { kind: 'segment'; index: number }
  | { kind: 'key'; index: number; segment: number }
  /** A graph point: time, and value when `valuePerPixel` is set (value graph). */
  | { kind: 'point'; index: number; valuePerPixel?: number };

/** The keys after dragging by `offset`: x in seconds, y in pixels (down lowers a value). */
export function draggedKeys(
  list: Keyframe[],
  drag: LaneDrag,
  offset: { x: number; y: number },
  clip: { fps: number; length: number },
): Keyframe[] {
  if (drag.kind === 'segment') return moveSegment(list, drag.index, offset.x, clip);
  const key = list[drag.index];
  if (!key) return list;
  const value =
    drag.kind === 'point' && drag.valuePerPixel
      ? key.value - offset.y * drag.valuePerPixel
      : undefined;
  return moveKey(list, drag.index, { at: key.at + offset.x, value }, clip);
}
