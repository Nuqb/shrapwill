import { useEffect, useState } from 'react';
import type { Clip, Edit } from '../../../types';
import { head } from '../constants';
import { useTimeline } from '../context';
import { keyframeStore, useKeyframeStore, type KeyframeFocus } from '../../keyframes/keyframeStore';
import {
  addReverse,
  linkedSegments,
  reversePlacement,
  type SegmentRef,
} from '../../keyframes/linked';

/** Pixels within which the ghost snaps to the end of the change it reverses. */
const SNAP = 6;

/** The changes the reverse copies: the chosen one, plus linked ones when linking is on. */
function reversedRefs(clip: Clip, placing: KeyframeFocus, linked: boolean): SegmentRef[] {
  const self = [{ property: placing.property, index: placing.index }];
  return linked ? linkedSegments(clip.props.keyframes, placing.property, placing.index) : self;
}

/** Writes the reverse at `start` as one undo step and opens the new change. */
function place(
  target: { clip: Clip; placing: KeyframeFocus; refs: SegmentRef[] },
  start: number,
  edit: (op: Edit) => Promise<unknown>,
) {
  const { clip, placing, refs } = target;
  const keys = clip.props.keyframes ?? {};
  const keyframes = addReverse(keys, refs, start);
  const index = keyframes[placing.property]!.findIndex((key) => key.at >= start - 1e-6);
  void edit({ type: 'properties', id: clip.id, props: { ...clip.props, keyframes } });
  keyframeStore.placeReverse(null);
  keyframeStore.focus({ clipId: clip.id, property: placing.property, index }, true);
}

/** Window listeners while placing: the pointer moves the ghost, a click places, Esc cancels. */
function listen(handlers: { move: (e: PointerEvent) => void; press: (e: PointerEvent) => void }) {
  const cancel = (e: KeyboardEvent) => {
    if (e.key === 'Escape') keyframeStore.placeReverse(null);
  };
  const block = (e: Event) => e.preventDefault();
  addEventListener('pointermove', handlers.move);
  addEventListener('pointerdown', handlers.press, true);
  addEventListener('contextmenu', block, true);
  addEventListener('keydown', cancel);
  return () => {
    removeEventListener('pointermove', handlers.move);
    removeEventListener('pointerdown', handlers.press, true);
    removeEventListener('contextmenu', block, true);
    removeEventListener('keydown', cancel);
  };
}

/** The clip, changes and ghost position while "Add reverse" waits for a spot. */
function useReversePlacement() {
  const { placing, linked } = useKeyframeStore();
  const { project, fps, ppf, edit, scroll } = useTimeline();
  const track = placing && project.tracks.find((t) => t.clips.some((c) => c.id === placing.clipId));
  const clip = placing && track?.clips.find((c) => c.id === placing.clipId);
  const changeEnd =
    clip && placing ? clip.props.keyframes?.[placing.property]?.[placing.index + 1]?.at : undefined;
  const [start, setStart] = useState<number | null>(null);
  const refs = clip && placing ? reversedRefs(clip, placing, linked) : [];
  const length = clip ? clip.duration / fps : 0;
  const spot = clip
    ? reversePlacement(clip.props.keyframes, refs, start ?? changeEnd ?? 0, length)
    : null;

  useEffect(() => setStart(null), [placing]);
  useEffect(() => {
    if (!placing) return;
    if (!clip || !track || track.locked || changeEnd === undefined)
      return keyframeStore.placeReverse(null);
    const content = () => scroll.current?.querySelector('.timeline-content');
    const localSeconds = (clientX: number) => {
      const left = content()?.getBoundingClientRect().left ?? 0;
      const seconds = Math.round((clientX - left - head) / ppf - clip.start) / fps;
      return Math.abs(seconds - changeEnd) * fps * ppf < SNAP ? changeEnd : seconds;
    };
    return listen({
      move: (e) => setStart(localSeconds(e.clientX)),
      press: (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.button !== 0 || !content()?.contains(e.target as Node))
          return keyframeStore.placeReverse(null);
        const at = reversePlacement(clip.props.keyframes, refs, localSeconds(e.clientX), length);
        if (at.ok) place({ clip, placing, refs }, at.start, edit);
      },
    });
  });
  return placing && clip && spot ? { clip, spot } : null;
}

/**
 * While "Add reverse" is waiting for a spot, a ghost of the reversed change follows
 * the pointer over its clip; a click places it there as one undo step. Esc, a
 * right-click or a click outside the timeline cancels.
 */
export function ReversePlacement() {
  const { fps, ppf, totalHeight } = useTimeline();
  const ghost = useReversePlacement();
  if (!ghost) return null;
  const { clip, spot } = ghost;
  const pps = fps * ppf;
  return (
    <div
      className={`keyframe-reverse-ghost ${spot.ok ? 'ok' : 'blocked'}`}
      aria-live="polite"
      style={{
        left: head + clip.start * ppf + spot.start * pps,
        width: Math.max(2, (spot.end - spot.start) * pps),
        height: totalHeight - 30,
      }}
    >
      <span>{spot.ok ? 'Reverse · click to place' : 'No room here'} · Esc cancels</span>
    </div>
  );
}
