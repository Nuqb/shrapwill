import type { Track } from '../../types';
import { clipInset, clipHeight, head, laneHeight, rowHeight, rulerHeight } from './constants';

/** A point or box in timeline-content pixels (header column and ruler included). */
export type Point = { x: number; y: number };
export type MarqueeBox = { left: number; top: number; width: number; height: number };

/** Pointer travel, in pixels, before a press on empty lane space becomes a box selection. */
export const marqueeThreshold = 4;

/** Normalizes two drag corners into a box that never extends into the track header column. */
export function marqueeBox(a: Point, b: Point): MarqueeBox {
  const left = Math.max(head, Math.min(a.x, b.x));
  const right = Math.max(head, Math.max(a.x, b.x));
  const top = Math.min(a.y, b.y);
  return { left, top, width: right - left, height: Math.max(a.y, b.y) - top };
}

/** Ids of clips on unlocked tracks whose drawn rectangle overlaps the box. */
export function clipsInMarquee(
  tracks: Track[],
  box: MarqueeBox,
  ppf: number,
  heights: Record<string, number> = {},
  below: Record<string, number> = {},
) {
  const right = box.left + box.width;
  const bottom = box.top + box.height;
  let offset = rulerHeight;
  return tracks.flatMap((track) => {
    const height = laneHeight(track, heights);
    const top = offset + clipInset;
    offset += height + (below[track.id] ?? 0);
    if (track.locked || top >= bottom || top + height - rowHeight + clipHeight <= box.top)
      return [];
    return track.clips
      .filter((clip) => {
        const start = head + clip.start * ppf;
        const end = start + Math.max(3, clip.duration * ppf);
        return start < right && end > box.left;
      })
      .map((clip) => clip.id);
  });
}

/** Adds boxed clips to the earlier selection without repeating ids. */
export function mergeSelection(base: string[], boxed: string[]) {
  return [...new Set([...base, ...boxed])];
}
