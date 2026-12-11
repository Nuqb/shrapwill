import type { Track } from '../../types';
export const head = 142;
/** Height of the sticky ruler above the first track. */
export const rulerHeight = 30;
/** Height of one track row, including its bottom border. */
export const rowHeight = 76;
/** Clip rectangle offset and height inside a track row (see `.timeline-clip`). */
export const clipInset = 2;
export const clipHeight = 71;

export function textTrack(track: Track) {
  return (
    track.kind === 'text' ||
    (track.kind === 'video' &&
      (!!track.textDefault ||
        (track.clips.length > 0 && track.clips.every((clip) => !!clip.title))))
  );
}
export function laneHeight(track: Track, heights: Record<string, number>) {
  return heights[track.id] ?? (textTrack(track) ? rowHeight / 2 : rowHeight);
}
