import { durationOf, fpsOf, type Edit, type Project } from '../../types';
import { head } from './constants';
import { keyframeFrames } from './keyframeEdits';

export function frameAfterRipple(before: Project, after: Project, edit: Edit, frame: number) {
  const explicitRipple = ['delete', 'trim_to_playhead'].includes(edit.type) && !!edit.ripple;
  if (before.id !== after.id || !(before.autoRipple || explicitRipple)) return frame;
  if (!['cut', 'delete', 'trim', 'trim_to_playhead'].includes(edit.type)) return frame;
  const oldClips = before.tracks.flatMap((track) => track.clips);
  const nextClips = after.tracks.flatMap((track) => track.clips);
  if (edit.type === 'trim') {
    const old = oldClips.find((clip) => clip.id === edit.id);
    const next = nextClips.find((clip) => clip.id === edit.id);
    if (!old || !next || next.duration >= old.duration) return frame;
    const length = old.duration - next.duration;
    const start = old.start + (edit.edge === 'left' ? 0 : next.duration);
    return frame - Math.min(length, Math.max(0, frame - start));
  }
  const remaining = new Set(nextClips.map((clip) => clip.id));
  const removed = oldClips
    .filter((clip) => !remaining.has(clip.id))
    .sort((a, b) => a.start - b.start);
  let coveredUntil = 0;
  let shift = 0;
  for (const clip of removed) {
    if (clip.start >= frame) break;
    const end = Math.min(frame, clip.start + clip.duration);
    shift += Math.max(0, end - Math.max(coveredUntil, clip.start));
    coveredUntil = Math.max(coveredUntil, end);
  }
  return frame - shift;
}

export function timelineBounds(project: Project, width: number) {
  const seconds = Math.max(1, durationOf(project) / fpsOf(project.fps));
  const viewport = Math.max(1, width - head - 16);
  const length = seconds + Math.min(5, Math.max(1, seconds * 0.04));
  const fitZoom = viewport / (length * 45);
  const minZoom = viewport / (Math.max(3600, length * 4) * 45);
  return { length, fitZoom, minZoom, maxZoom: Math.max(8, fitZoom * 8) };
}

/** Screen pixels within which a drag snaps to a target. */
export const SNAP_PIXELS = 8;

/**
 * Timeline frames things snap to: the start, every clip edge and every
 * keyframe. Clips in `exclude` (for example, the ones being dragged) and their
 * keyframes are left out.
 */
export function snapTargets(project: Project, exclude: readonly string[] = []) {
  const fps = fpsOf(project.fps);
  const frames = [0];
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (exclude.includes(clip.id)) continue;
      frames.push(clip.start, clip.start + clip.duration);
      for (const key of keyframeFrames(clip, fps)) frames.push(clip.start + key);
    }
  }
  return frames;
}

/** The target nearest `requested` within the snap distance, or `requested`. */
export function nearestTarget(targets: number[], requested: number, pixelsPerFrame: number) {
  let nearest = requested;
  let distance = SNAP_PIXELS / pixelsPerFrame;
  for (const frame of targets) {
    const gap = Math.abs(frame - requested);
    if (gap < distance) {
      nearest = frame;
      distance = gap;
    }
  }
  return nearest;
}

export function snapPlayhead(project: Project, requested: number, pixelsPerFrame: number) {
  return nearestTarget(snapTargets(project), requested, pixelsPerFrame);
}

/**
 * Scroll offset that keeps the playhead at the same screen position after a
 * zoom change, or centres it when it was off screen. Positions are lane pixels.
 */
export function zoomAnchorScroll(view: {
  frame: number;
  ppf: number;
  nextPpf: number;
  scrollLeft: number;
  lane: number;
}) {
  const onScreen = view.frame * view.ppf - view.scrollLeft;
  const offset = onScreen >= 0 && onScreen <= view.lane ? onScreen : view.lane / 2;
  return Math.max(0, view.frame * view.nextPpf - offset);
}

export function directionalSelection(
  project: Project,
  direction: 'forward' | 'backward',
  at: number,
) {
  return project.tracks
    .filter((track) => !track.locked)
    .flatMap((track) =>
      track.clips
        .filter((clip) =>
          direction === 'forward' ? clip.start + clip.duration > at : clip.start <= at,
        )
        .map((clip) => clip.id),
    );
}

/** Visual diameter in timeline pixels, shared by clip markers and expanded lanes. */
export function keyframeMarkerSize(zoom: number) {
  return Math.max(4, Math.min(14, 11 * Math.sqrt(zoom)));
}

/** Keep the centre inside the clip even when the marker is wider than the clip. */
export function keyframeDiamondLeft(frame: number, ppf: number, clipWidth: number, size: number) {
  const inset = Math.min(size, clipWidth) / 2;
  return Math.min(clipWidth - inset, Math.max(inset, frame * ppf));
}

/** Widest a trim handle gets; matches the full-size `.trim-handle` grab area. */
const trimHandleMax = 6;
/** Below this clip width there is no room to trim and still grab the clip to move it. */
const trimHandleMinClip = 12;

/**
 * Width of each trim handle for a clip drawn `clipWidth` pixels wide. Narrow
 * clips get thinner handles so the middle stays free for moving; very narrow
 * clips get none (0), so the whole clip moves. Zoom in to trim those.
 */
export function trimHandleWidth(clipWidth: number) {
  if (clipWidth < trimHandleMinClip) return 0;
  return Math.min(trimHandleMax, Math.max(2, Math.floor(clipWidth / 4)));
}

/**
 * Start frame for an item dropped from the library: when its start or end
 * comes within 8 pixels of the playhead, the timeline start, a clip edge or a
 * keyframe, it lands exactly there.
 */
export function snapDropFrame(
  project: Project,
  requested: number,
  length: number,
  view: { playhead: number; ppf: number },
) {
  const targets = [view.playhead, ...snapTargets(project)];
  let start = requested;
  let distance = SNAP_PIXELS / view.ppf;
  for (const target of targets) {
    for (const offset of [0, length]) {
      const gap = Math.abs(requested + offset - target);
      if (gap >= distance || target - offset < 0) continue;
      start = target - offset;
      distance = gap;
    }
  }
  return start;
}

/**
 * Timeline frame (fractional) under a pointer at `clientX`, or null when the
 * pointer is over the track headers rather than a lane.
 */
export function frameAtPointer(
  clientX: number,
  view: { left: number; scrollLeft: number; ppf: number },
) {
  const x = clientX - view.left - head;
  if (x < 0) return null;
  return Math.max(0, (x + view.scrollLeft) / view.ppf);
}
