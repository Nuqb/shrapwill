import type { Edit, Track } from '../../types';

/** An empty stretch of one track between two clips (or before its first clip), in frames. */
export type TrackGap = { track: string; start: number; end: number };

/**
 * The empty stretch of an unlocked track containing `frame`, bounded by the
 * clip before it (or the timeline start) and the next clip. Empty space after
 * the last clip is not a gap, and neither is a frame covered by a clip.
 */
export function gapAt(track: Track, frame: number): TrackGap | null {
  if (track.locked) return null;
  let start = 0;
  let end = Infinity;
  for (const clip of track.clips) {
    const clipEnd = clip.start + clip.duration;
    if (clip.start <= frame && clipEnd > frame) return null;
    if (clipEnd <= frame) start = Math.max(start, clipEnd);
    else end = Math.min(end, clip.start);
  }
  return Number.isFinite(end) && end > start ? { track: track.id, start, end } : null;
}

/**
 * One undoable move that closes the gap: every clip after it on the track
 * shifts left by its length. Linked clips move with them, and the core rejects
 * the move if a locked partner or an overlap would result.
 */
export function closeGapEdit(track: Track, gap: TrackGap): Edit | null {
  const ids = track.clips.filter((clip) => clip.start >= gap.end).map((clip) => clip.id);
  if (!ids.length) return null;
  return { type: 'move', ids, delta: gap.start - gap.end };
}
