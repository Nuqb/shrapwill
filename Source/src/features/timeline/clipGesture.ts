import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import { acceptsDrop, clampGestureDelta, linkedClipIds, type Gesture } from '../../timelineGesture';
import { fpsOf, type Clip, type Project, type Track } from '../../types';
import type { ContextMenu, Props } from './types';
import { directionalSelection, snapTargets, SNAP_PIXELS } from './geometry';
import { edgeScroller } from './usePlayheadSeek';

type PointerInput = { event: React.PointerEvent; clip: Clip; track: Track; edge: Gesture['edge'] };
type Latest = { project: Project; zoom: number; snap: boolean; frame: number };
export interface GestureContext
  extends Pick<
    Props,
    'project' | 'selected' | 'tool' | 'onToolChange' | 'edit' | 'onSelected' | 'onFrame'
  > {
  ppf: number;
  latest: MutableRefObject<Latest>;
  committing: MutableRefObject<boolean>;
  cleanupGesture: MutableRefObject<() => void>;
  scroll: RefObject<HTMLDivElement | null>;
  setGesture: Dispatch<SetStateAction<Gesture | null>>;
  setContext: Dispatch<SetStateAction<ContextMenu | null>>;
}

function splitWithRazor(ctx: GestureContext, input: PointerInput) {
  const { event, clip, track } = input;
  if (track.locked || clip.duration < 2) return;
  const lane = event.currentTarget.parentElement!.getBoundingClientRect();
  const at = Math.round((event.clientX - lane.left) / ctx.ppf);
  if (at <= clip.start || at >= clip.start + clip.duration) return;
  const ids = event.shiftKey
    ? ctx.project.tracks
        .filter((t) => !t.locked)
        .flatMap((t) =>
          t.clips.filter((c) => at > c.start && at < c.start + c.duration).map((c) => c.id),
        )
    : [clip.id];
  ctx.onFrame(at);
  ctx.onSelected([clip.id]);
  void ctx.edit({ type: 'split', ids, frame: at });
}

function selectedIds(ctx: GestureContext, input: PointerInput) {
  const { event, clip } = input;
  if (ctx.tool === 'forward' || ctx.tool === 'backward') {
    return directionalSelection(
      ctx.project,
      ctx.tool,
      ctx.tool === 'forward' ? clip.start : clip.start + clip.duration - 1,
    );
  }
  const selected = ctx.selected;
  if (event.ctrlKey || event.metaKey) {
    return selected.includes(clip.id)
      ? selected.filter((id) => id !== clip.id)
      : [...selected, clip.id];
  }
  return selected.includes(clip.id) ? selected : [clip.id];
}

export function startClipGesture(ctx: GestureContext, input: PointerInput) {
  const { event, clip, track, edge } = input;
  if (event.button !== 0 || ctx.committing.current) return;
  event.preventDefault();
  event.stopPropagation();
  window.getSelection()?.removeAllRanges();
  ctx.setContext(null);
  if (ctx.tool === 'razor') return splitWithRazor(ctx, input);
  const ids = selectedIds(ctx, input);
  const directional = ctx.tool === 'forward' || ctx.tool === 'backward';
  if (directional) ctx.onToolChange('select');
  const collapseOnClick = !directional && !event.ctrlKey && !event.metaKey && ids.length > 1;
  ctx.onSelected(ids);
  if (!ids.includes(clip.id)) return;
  const ordered = [clip.id, ...ids.filter((id) => id !== clip.id)];
  const affected = linkedClipIds(ctx.project, edge === 'move' ? ordered : [clip.id]);
  if (ctx.project.tracks.some((t) => t.locked && t.clips.some((c) => affected.includes(c.id))))
    return collapseOnClick ? ctx.onSelected([clip.id]) : undefined;
  const gesture: Gesture = {
    id: clip.id,
    edge,
    startX: event.clientX,
    delta: 0,
    track: track.id,
    sourceTrack: track.id,
    origin: clip,
    ids: ordered,
  };
  new ClipGestureSession(ctx, { gesture, clip, track, affected, collapseOnClick }).attach(
    event.clientY,
  );
}

/**
 * Clip edges that can snap. A trim snaps its one edge; a move snaps the start
 * and end of every moving clip, so a group snaps by its outer ends as well as
 * by the clip under the pointer.
 */
function snapEdges(project: Project, gesture: Gesture, affected: string[]) {
  const start = gesture.origin.start;
  const end = start + gesture.origin.duration;
  if (gesture.edge === 'right') return [end];
  if (gesture.edge === 'left') return [start];
  const moving = project.tracks.flatMap((t) => t.clips).filter((c) => affected.includes(c.id));
  return [...new Set([start, end, ...moving.flatMap((c) => [c.start, c.start + c.duration])])];
}

export function snapDelta(
  latest: Pick<Latest, 'project' | 'snap' | 'frame'>,
  gesture: Gesture,
  affected: string[],
  input: { pixels: number; delta: number },
) {
  return snapMove(latest, gesture, affected, input).delta;
}

/**
 * The snapped drag delta, plus the clip edge or keyframe it snapped to. `guide` is null when
 * nothing snapped or it snapped to the start or the playhead, which already show.
 */
export function snapMove(
  latest: Pick<Latest, 'project' | 'snap' | 'frame'>,
  gesture: Gesture,
  affected: string[],
  input: { pixels: number; delta: number },
): { delta: number; guide: number | null } {
  const { pixels, delta } = input;
  if (!latest.snap) return { delta, guide: null };
  // Edges and keyframes of clips staying put; the first target is the timeline start.
  const marks = snapTargets(latest.project, affected).slice(1);
  const targets = [0, latest.frame, ...marks];
  let nearest = delta;
  let snappedTo: number | null = null;
  let best = SNAP_PIXELS / pixels;
  for (const edge of snapEdges(latest.project, gesture, affected)) {
    for (const point of targets) {
      const distance = Math.abs(edge + delta - point);
      if (distance >= best) continue;
      best = distance;
      nearest = point - edge;
      snappedTo = point;
    }
  }
  const guide =
    snappedTo !== null && snappedTo !== latest.frame && marks.includes(snappedTo)
      ? snappedTo
      : null;
  return { delta: nearest, guide };
}

function scrollTracks(scroll: HTMLDivElement | null, event: PointerEvent) {
  if (!scroll) return;
  const bounds = scroll.getBoundingClientRect();
  if (event.clientY > bounds.bottom - 25) scroll.scrollTop += 12;
  if (event.clientY < bounds.top + 50) scroll.scrollTop -= 12;
}

type SessionInput = {
  gesture: Gesture;
  clip: Clip;
  track: Track;
  affected: string[];
  collapseOnClick: boolean;
};
class ClipGestureSession {
  private startScroll = 0;
  private pointerY = 0;
  private startY = 0;
  private dragged = false;
  private scroller: ReturnType<typeof edgeScroller>;

  constructor(
    private ctx: GestureContext,
    private input: SessionInput,
  ) {
    this.startScroll = ctx.scroll.current?.scrollLeft ?? 0;
    this.scroller = edgeScroller(ctx.scroll, (x) => this.update(x, this.pointerY));
  }

  attach(startY: number) {
    this.startY = startY;
    this.ctx.cleanupGesture.current = this.cleanup;
    const { edge } = this.input.gesture;
    if (edge === 'left' || edge === 'right') {
      this.ctx.setGesture(this.input.gesture);
      document.body.dataset.trimming = edge;
    }
    // A move keeps the clip clickable until the pointer passes the drag threshold.
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.cancel);
    window.addEventListener('blur', this.cancel);
    window.addEventListener('keydown', this.key, true);
  }

  private cleanup = () => {
    this.scroller.stop();
    delete document.body.dataset.trimming;
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.cancel);
    window.removeEventListener('blur', this.cancel);
    window.removeEventListener('keydown', this.key, true);
    this.ctx.cleanupGesture.current = () => {};
  };

  private cancel = () => {
    this.cleanup();
    this.ctx.setGesture(null);
  };

  private key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.cancel();
  };

  private move = (event: PointerEvent) => {
    if (
      !this.dragged &&
      Math.hypot(event.clientX - this.input.gesture.startX, event.clientY - this.startY) < 3
    )
      return;
    this.dragged = true;
    this.pointerY = event.clientY;
    scrollTracks(this.ctx.scroll.current, event);
    this.update(event.clientX, event.clientY);
    this.scroller.follow(event.clientX);
  };

  private update(x: number, y: number) {
    const { gesture, track, affected } = this.input;
    const latest = this.ctx.latest.current;
    const pixels = (45 * latest.zoom) / fpsOf(latest.project.fps);
    const scrolled = (this.ctx.scroll.current?.scrollLeft ?? this.startScroll) - this.startScroll;
    const raw = Math.round((x - gesture.startX + scrolled) / pixels);
    const snapped = snapMove(latest, gesture, affected, { pixels, delta: raw });
    gesture.delta = clampGestureDelta(latest.project, gesture, snapped.delta);
    // Only show the guide when clamping kept the clip on the snapped edge.
    gesture.snapGuide = gesture.delta === snapped.delta ? snapped.guide : null;
    if (gesture.edge === 'move') {
      const lane = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-track]');
      if (lane) {
        const target = latest.project.tracks.find((t) => t.id === lane.dataset.track);
        gesture.track = target && acceptsDrop(track, target, gesture.ids) ? target.id : track.id;
      }
    }
    this.ctx.setGesture({ ...gesture });
  }

  private up = async () => {
    this.cleanup();
    const { gesture, clip, track } = this.input;
    if (!this.dragged && this.input.collapseOnClick) this.ctx.onSelected([clip.id]);
    if (!gesture.delta && gesture.track === track.id) return this.ctx.setGesture(null);
    this.ctx.committing.current = true;
    try {
      if (gesture.edge === 'move') {
        await this.ctx.edit({
          type: 'move',
          ids: gesture.ids,
          delta: gesture.delta,
          target_track: gesture.track,
        });
      } else {
        await this.ctx.edit({
          type: 'trim',
          id: clip.id,
          edge: gesture.edge,
          frame:
            (gesture.edge === 'left' ? clip.start : clip.start + clip.duration) + gesture.delta,
        });
      }
    } finally {
      this.ctx.committing.current = false;
      this.ctx.setGesture(null);
    }
  };
}
