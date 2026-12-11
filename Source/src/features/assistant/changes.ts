// Describes what an operation changed, so the agent learns new ids without another read.
import type { Snapshot } from '../../types';

type ClipRow = { id: string; name: string; track: string; start: number; duration: number };

function clipRows(snap: Snapshot) {
  const rows = new Map<string, ClipRow & { key: string }>();
  for (const track of snap.project.tracks)
    for (const clip of track.clips)
      rows.set(clip.id, {
        id: clip.id,
        name: clip.name,
        track: track.id,
        start: clip.start,
        duration: clip.duration,
        key: JSON.stringify(clip),
      });
  return rows;
}

const strip = ({ id, name, track, start, duration }: ClipRow) => ({
  id,
  name,
  track,
  start,
  duration,
});

/** Added, removed and changed clips, tracks and media between two snapshots. */
export function describeChanges(before: Snapshot, after: Snapshot) {
  const a = clipRows(before);
  const b = clipRows(after);
  const added = [...b.values()].filter((row) => !a.has(row.id)).map(strip);
  const removed = [...a.keys()].filter((id) => !b.has(id));
  const changed = [...b.values()]
    .filter((row) => a.has(row.id) && a.get(row.id)!.key !== row.key)
    .map(strip);
  const oldTracks = new Set(before.project.tracks.map((t) => t.id));
  const newTracks = new Set(after.project.tracks.map((t) => t.id));
  const oldMedia = new Set(before.project.assets.map((m) => m.id));
  const result: Record<string, unknown> = {};
  if (added.length)
    result.addedClips =
      added.length > 60 ? { count: added.length, first: added.slice(0, 60) } : added;
  if (removed.length) result.removedClips = removed;
  if (changed.length) result.changedClips = changed.length > 40 ? changed.length : changed;
  const addedTracks = after.project.tracks
    .filter((t) => !oldTracks.has(t.id))
    .map((t) => ({ id: t.id, name: t.name, kind: t.kind }));
  if (addedTracks.length) result.addedTracks = addedTracks;
  const removedTracks = [...oldTracks].filter((id) => !newTracks.has(id));
  if (removedTracks.length) result.removedTracks = removedTracks;
  const addedMedia = after.project.assets
    .filter((m) => !oldMedia.has(m.id))
    .map((m) => ({ id: m.id, name: m.name, kind: m.kind, seconds: m.duration }));
  if (addedMedia.length) result.addedMedia = addedMedia;
  const { project: p0 } = before;
  const { project: p1 } = after;
  if (
    p0.width !== p1.width ||
    p0.height !== p1.height ||
    p0.fps.num !== p1.fps.num ||
    p0.fps.den !== p1.fps.den ||
    p0.name !== p1.name
  )
    result.project = { name: p1.name, width: p1.width, height: p1.height, fps: p1.fps };
  return result;
}
