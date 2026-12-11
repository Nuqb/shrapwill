import type { Snapshot } from '../../types';

/**
 * Finds the right-hand pieces a split at `frame` created for `ids`.
 * A split keeps each original clip ID on its left piece and gives the right
 * piece a new ID starting at the split frame on the same track.
 */
export function rightPiecesAfterSplit(
  before: Snapshot,
  after: Snapshot,
  ids: string[],
  frame: number,
): string[] {
  const existing = new Set(before.project.tracks.flatMap((t) => t.clips.map((c) => c.id)));
  return after.project.tracks
    .filter((track) => track.clips.some((clip) => ids.includes(clip.id)))
    .flatMap((track) => track.clips)
    .filter((clip) => clip.start === frame && !existing.has(clip.id))
    .map((clip) => clip.id);
}
