import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { head } from './constants';

/** Distance from a lane edge where dragging the playhead starts scrolling. */
const EDGE = 40;
/** Fastest auto-scroll, in pixels per animation frame, reached at the very edge. */
const MAX_STEP = 24;

/** Pixels to scroll this frame for a pointer at `x`; negative scrolls left. */
export function edgeScrollStep(x: number, bounds: { left: number; right: number }) {
  const from = bounds.left + head;
  if (x < from + EDGE) return -Math.ceil(MAX_STEP * Math.min(1, (from + EDGE - x) / EDGE));
  if (x > bounds.right - EDGE)
    return Math.ceil(MAX_STEP * Math.min(1, (x - bounds.right + EDGE) / EDGE));
  return 0;
}

/**
 * Keeps scrolling while the pointer is held near a lane edge, re-seeking each
 * frame so the playhead stays under the pointer.
 */
export function edgeScroller(
  scroll: RefObject<HTMLDivElement | null>,
  update: (x: number) => void,
) {
  let pointerX = 0;
  let request = 0;
  const tick = () => {
    request = 0;
    const host = scroll.current;
    if (!host) return;
    const before = host.scrollLeft;
    host.scrollLeft += edgeScrollStep(pointerX, host.getBoundingClientRect());
    if (host.scrollLeft === before) return;
    update(pointerX);
    request = requestAnimationFrame(tick);
  };
  return {
    follow(x: number) {
      pointerX = x;
      if (!request) request = requestAnimationFrame(tick);
    },
    stop: () => cancelAnimationFrame(request),
  };
}

type SeekOptions = {
  scroll: RefObject<HTMLDivElement | null>;
  ppf: number;
  onFrame: (frame: number) => void;
  projectId: string;
  resolveFrame: (frame: number) => number;
};
export function usePlayheadSeek({ scroll, ppf, onFrame, projectId, resolveFrame }: SeekOptions) {
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), [projectId]);
  return useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !scroll.current) return;
      event.preventDefault();
      cleanup.current();
      const target = event.currentTarget;
      target.focus({ preventScroll: true });
      const listeners = new AbortController();
      const options = { signal: listeners.signal };
      target.setPointerCapture(event.pointerId);
      const update = (x: number) => {
        const host = scroll.current;
        if (host)
          onFrame(
            resolveFrame(
              Math.max(
                0,
                Math.round((x - host.getBoundingClientRect().left + host.scrollLeft - head) / ppf),
              ),
            ),
          );
      };
      const edge = edgeScroller(scroll, update);
      const move = (e: PointerEvent) => {
        if (e.pointerId !== event.pointerId) return;
        update(e.clientX);
        edge.follow(e.clientX);
      };
      const finish = (ended: Event) => {
        if (ended instanceof PointerEvent && ended.pointerId !== event.pointerId) return;
        cleanup.current();
      };
      cleanup.current = () => {
        listeners.abort();
        edge.stop();
        cleanup.current = () => {};
        if (target.hasPointerCapture(event.pointerId))
          target.releasePointerCapture(event.pointerId);
      };
      update(event.clientX);
      window.addEventListener('pointermove', move, options);
      window.addEventListener('pointerup', finish, options);
      window.addEventListener('pointercancel', finish, options);
      window.addEventListener('blur', finish, options);
      target.addEventListener('lostpointercapture', finish, options);
      window.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Escape') cleanup.current();
        },
        options,
      );
    },
    [scroll, ppf, onFrame, resolveFrame],
  );
}
