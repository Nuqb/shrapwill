import { useEffect, useRef, type PointerEvent } from 'react';

/** Pixels the pointer moves before a press on a number box becomes a drag. */
const dragThreshold = 3;

type Range = { min: number; max: number };

/**
 * How much one pixel of dragging changes a value: 1, or 0.1 while Shift is held. Short
 * ranges, such as -1 to 1, scale down so a full sweep still takes about 100 pixels.
 * Movements smaller than the box shows add up until they change the shown value.
 */
export function scrubIncrement({ min, max }: Range, fine: boolean) {
  const coarse = Math.min(1, (max - min) / 100);
  return fine ? coarse / 10 : coarse;
}

type Scrub = {
  id: number;
  input: HTMLInputElement;
  /** Horizontal travel so far, before the drag threshold is reached. */
  travel: number;
  /** The unrounded value, so small movements add up. */
  exact: number;
  value: number;
  moved: boolean;
};

type Options = Range & {
  value: number;
  bounded: (n: number) => number;
  onStart: () => void;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
};

/**
 * Click and drag left or right on a number box to change it. While dragging, the
 * pointer is locked and hidden, so it stays over the box however far it moves.
 * A click without a drag selects the text for typing.
 */
export function useNumberScrub(options: Options) {
  const drag = useRef<Scrub | null>(null);
  const latest = useRef(options);
  latest.current = options;

  const finish = (commit: boolean) => {
    const active = drag.current;
    if (!active) return false;
    drag.current = null;
    active.input.classList.remove('is-scrubbing');
    if (document.pointerLockElement === active.input) document.exitPointerLock();
    if (active.moved && commit) latest.current.onCommit(active.value);
    return active.moved;
  };

  useEffect(() => {
    // Escape or switching windows releases the lock; keep what the drag set.
    const lockChanged = () => {
      const active = drag.current;
      if (active?.moved && document.pointerLockElement !== active.input) finish(true);
    };
    document.addEventListener('pointerlockchange', lockChanged);
    return () => {
      document.removeEventListener('pointerlockchange', lockChanged);
      finish(true);
    };
  }, []);

  const beginDrag = (active: Scrub) => {
    active.moved = true;
    active.input.classList.add('is-scrubbing');
    latest.current.onStart();
    // Locking releases pointer capture; the locked box still receives every move.
    void Promise.resolve(active.input.requestPointerLock?.()).catch(() => undefined);
  };

  const onPointerDown = (event: PointerEvent<HTMLInputElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    event.preventDefault();
    const input = event.currentTarget;
    input.focus({ preventScroll: true });
    input.setPointerCapture(event.pointerId);
    const { value } = latest.current;
    drag.current = { id: event.pointerId, input, travel: 0, exact: value, value, moved: false };
  };

  const onPointerMove = (event: PointerEvent<HTMLInputElement>) => {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    let distance = event.movementX;
    if (!active.moved) {
      active.travel += distance;
      if (Math.abs(active.travel) < dragThreshold) return;
      distance = active.travel;
      beginDrag(active);
    }
    const { min, max, bounded, onChange } = latest.current;
    const exact = active.exact + distance * scrubIncrement(latest.current, event.shiftKey);
    // Clamp the running total so turning back at a limit responds at once.
    active.exact = Math.max(min, Math.min(max, exact));
    const next = bounded(active.exact);
    if (next === active.value) return;
    active.value = next;
    onChange(next);
  };

  const onPointerUp = (event: PointerEvent<HTMLInputElement>) => {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    if (!finish(true)) event.currentTarget.select();
  };

  const onLostPointerCapture = (event: PointerEvent<HTMLInputElement>) => {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    // Capture is handed to the pointer lock once a drag starts.
    if (!active.moved) finish(false);
  };

  return { onPointerDown, onPointerMove, onPointerUp, onLostPointerCapture };
}
