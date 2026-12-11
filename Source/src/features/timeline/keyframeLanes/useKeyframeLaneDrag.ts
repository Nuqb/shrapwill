import { useRef } from 'react';
import type { Clip, Edit, KeyedProperty, Keyframes, Properties } from '../../../types';
import { keyframeStore } from '../../keyframes/keyframeStore';
import { linkedKeys, linkedSegments, type SegmentRef } from '../../keyframes/linked';
import { draggedKeys, type LaneDrag } from './drag';

/** Pointer travel, in pixels, before a press on a bar or point becomes a drag. */
const DRAG_START = 3;

type Lane = {
  clip: Clip;
  property: KeyedProperty;
  fps: number;
  /** Pixels per second on the timeline. */
  pps: number;
  locked: boolean;
  edit: (op: Edit) => Promise<unknown>;
  onDraft?: (props: Properties | null) => void;
  /** Selects the clip, so its keyframes open in the inspector. */
  onSelect: () => void;
};

export type { LaneDrag };

/** The keys and properties a drag moves: the pressed one, plus linked ones when linking is on. */
function dragTargets(keys: Keyframes | undefined, property: KeyedProperty, drag: LaneDrag) {
  const self: SegmentRef[] = [{ property, index: drag.index }];
  if (!keyframeStore.get().linked) return self;
  return drag.kind === 'segment'
    ? linkedSegments(keys, property, drag.index)
    : linkedKeys(keys, property, drag.index);
}

/** Every target moved by the same pointer offset; only the pressed key changes value. */
function movedKeys(
  keys: Keyframes,
  targets: SegmentRef[],
  drag: LaneDrag,
  offset: { x: number; y: number },
  clip: { fps: number; length: number },
): Keyframes {
  const next = { ...keys };
  targets.forEach(({ property, index }, n) => {
    const own: LaneDrag =
      drag.kind === 'point' && n > 0 ? { kind: 'point', index } : ({ ...drag, index } as LaneDrag);
    next[property] = draggedKeys(keys[property] ?? [], own, offset, clip);
  });
  return next;
}

/**
 * Press handling for keyframe rows: a click focuses the bar or key and opens it in
 * the Keyframes tab; a drag retimes (or, on the value graph, also re-values) keys
 * with a live preview, and the release records one undo step.
 */
export function useKeyframeLaneDrag(lane: Lane) {
  const latest = useRef(lane);
  latest.current = lane;
  const active = useRef<(() => void) | null>(null);

  return (e: React.PointerEvent, drag: LaneDrag) => {
    if (e.button !== 0 || active.current || keyframeStore.get().placing) return;
    e.preventDefault();
    e.stopPropagation();
    const { clip, property } = latest.current;
    latest.current.onSelect();
    const focusIndex = drag.kind === 'key' ? drag.segment : drag.index;
    keyframeStore.focus(
      { clipId: clip.id, property, index: focusIndex, key: drag.kind === 'point' },
      true,
    );
    if (latest.current.locked) return;

    const keys = clip.props.keyframes ?? {};
    const targets = dragTargets(keys, property, drag);
    const origin = { x: e.clientX, y: e.clientY };
    let next: Keyframes | null = null;
    const move = (ev: PointerEvent) => {
      const [dx, dy] = [ev.clientX - origin.x, ev.clientY - origin.y];
      if (!next && Math.hypot(dx, dy) < DRAG_START) return;
      const { fps, pps, onDraft } = latest.current;
      const span = { fps, length: clip.duration / fps };
      next = movedKeys(keys, targets, drag, { x: dx / pps, y: dy }, span);
      keyframeStore.setDragDraft({ clipId: clip.id, keys: next });
      onDraft?.({ ...clip.props, keyframes: next });
    };
    const stop = (commit: boolean) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      active.current = null;
      if (!next) return;
      const props = { ...clip.props, keyframes: next };
      const done = () => {
        keyframeStore.setDragDraft(null);
        latest.current.onDraft?.(null);
      };
      if (commit && JSON.stringify(props) !== JSON.stringify(clip.props))
        void latest.current.edit({ type: 'properties', id: clip.id, props }).finally(done);
      else done();
    };
    const up = () => stop(true);
    const cancel = () => stop(false);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    active.current = cancel;
  };
}
