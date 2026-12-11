// Plain, compact descriptions of the project for the agent. Folder paths are left
// out: the agent sees file names only.
import { defaults, fpsOf, durationOf, type Clip, type Project, type Snapshot } from '../../types';

const MAX_CLIPS = 300;

export type EditorView = {
  snap: Snapshot;
  selected: string[];
  selectedTracks: string[];
  frame: number;
  playing: boolean;
};

const fileName = (path: string | null) => (path ? (path.split(/[\\/]/).pop() ?? null) : null);
const round = (value: number) => Math.round(value * 1000) / 1000;

function clipLine(clip: Clip, fps: number) {
  const text = clip.title?.text?.replace(/\s+/g, ' ');
  return {
    id: clip.id,
    name: clip.name,
    start: clip.start,
    duration: clip.duration,
    seconds: [round(clip.start / fps), round((clip.start + clip.duration) / fps)],
    ...(clip.mediaId ? { mediaId: clip.mediaId, sourceIn: round(clip.sourceIn) } : {}),
    ...(clip.link ? { link: clip.link } : {}),
    ...(clip.audioEnabled ? {} : { audioEnabled: false }),
    ...(text ? { text: text.length > 80 ? `${text.slice(0, 80)}…` : text } : {}),
    ...(clip.title?.caption ? { speaker: clip.title.caption.name } : {}),
    ...(clip.title?.template ? { layeredTitle: true } : {}),
    ...(clip.transition ? { transition: clip.transition } : {}),
    ...(changedKeys(clip).length ? { changed: changedKeys(clip) } : {}),
  };
}

/** Names of the properties that differ from a new clip's. */
function changedKeys(clip: Clip) {
  const base = defaults as unknown as Record<string, unknown>;
  const props = clip.props as unknown as Record<string, unknown>;
  return Object.keys(props).filter(
    (key) => props[key] !== undefined && JSON.stringify(props[key]) !== JSON.stringify(base[key]),
  );
}

type Range = { trackId?: string; from?: number; to?: number };

/** The project, tracks, clips and media, with the editor's selection and playhead. */
export function projectOverview(view: EditorView, range: Range = {}) {
  const { snap } = view;
  const p = snap.project;
  const fps = fpsOf(p.fps);
  let listed = 0;
  const tracks = p.tracks
    .filter((track) => !range.trackId || track.id === range.trackId)
    .map((track, index) => {
      const inRange = track.clips.filter(
        (clip) =>
          (range.from === undefined || clip.start + clip.duration > range.from) &&
          (range.to === undefined || clip.start < range.to),
      );
      const shown = inRange.slice(0, Math.max(0, MAX_CLIPS - listed));
      listed += shown.length;
      return {
        id: track.id,
        name: track.name,
        kind: track.kind,
        ...(range.trackId && track.textDefault ? { textDefault: track.textDefault } : {}),
        order: index,
        ...(track.locked ? { locked: true } : {}),
        ...(track.muted ? { muted: true } : {}),
        ...(track.visible ? {} : { hidden: true }),
        clipCount: track.clips.length,
        clips: shown.map((clip) => clipLine(clip, fps)),
        ...(shown.length < inRange.length ? { more: inRange.length - shown.length } : {}),
      };
    });
  return {
    project: projectFacts(p, fps),
    file: fileName(snap.path),
    unsavedChanges: snap.dirty,
    canUndo: snap.canUndo,
    canRedo: snap.canRedo,
    playhead: { frame: view.frame, seconds: round(view.frame / fps) },
    selectedClips: view.selected,
    selectedTracks: view.selectedTracks,
    tracks,
    media: p.assets.map((asset) => ({
      id: asset.id,
      name: asset.name,
      file: fileName(asset.path),
      kind: asset.kind,
      seconds: round(asset.duration),
      ...(asset.kind !== 'audio' ? { size: [asset.width, asset.height] } : {}),
      hasAudio: asset.hasAudio,
      ...(asset.missing ? { missing: true } : {}),
    })),
    ...(listed >= MAX_CLIPS
      ? { note: 'Some clips are not listed. Pass trackId, from and to to see them.' }
      : {}),
  };
}

function projectFacts(p: Project, fps: number) {
  const end = durationOf(p);
  return {
    id: p.id,
    name: p.name,
    width: p.width,
    height: p.height,
    fps: { num: p.fps.num, den: p.fps.den, perSecond: round(fps) },
    durationFrames: end,
    durationSeconds: round(end / fps),
    magneticTimeline: p.magneticTimeline,
    autoRipple: !!p.autoRipple,
    connectedClips: !!p.connectedClips,
  };
}

/** One clip in full, with its properties that differ from a new clip's. */
export function clipDetails(snap: Snapshot, id: string) {
  const p = snap.project;
  const track = p.tracks.find((t) => t.clips.some((c) => c.id === id));
  const clip = track?.clips.find((c) => c.id === id);
  if (!track || !clip) return undefined;
  const fps = fpsOf(p.fps);
  const props = clip.props as unknown as Record<string, unknown>;
  const asset = p.assets.find((a) => a.id === clip.mediaId);
  return {
    ...clipLine(clip, fps),
    track: { id: track.id, name: track.name, kind: track.kind, locked: track.locked },
    media: asset
      ? { id: asset.id, name: asset.name, kind: asset.kind, seconds: asset.duration }
      : null,
    properties: Object.fromEntries(changedKeys(clip).map((key) => [key, props[key]])),
    title: clip.title && { ...clip.title, imagePath: fileName(clip.title.imagePath) },
  };
}
