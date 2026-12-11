import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import type { Track } from '../../types';
import { edgeScroller } from './usePlayheadSeek';
import {
  clipsInMarquee,
  marqueeBox,
  marqueeThreshold,
  mergeSelection,
  type MarqueeBox,
  type Point,
} from './marquee';

type MarqueeOptions = {
  scroll: RefObject<HTMLDivElement | null>;
  tracks: Track[];
  heights: Record<string, number>;
  /** Extra height drawn below a track (keyframe rows). */
  below: Record<string, number>;
  ppf: number;
  selected: string[];
  onSelected: (ids: string[]) => void;
  projectId: string;
};
type Latest = MutableRefObject<MarqueeOptions>;

function contentPoint(host: HTMLElement, x: number, y: number): Point {
  const rect = host.getBoundingClientRect();
  return { x: x - rect.left + host.scrollLeft, y: y - rect.top + host.scrollTop };
}

/** Redraws the box at the pointer and selects what it touches, skipping repeat selections. */
function boxSelector(
  latest: Latest,
  drag: { origin: Point; pointer: Point; base: string[] },
  setMarquee: (box: MarqueeBox) => void,
) {
  let shown = '';
  return () => {
    const { scroll, tracks, ppf, onSelected } = latest.current;
    if (!scroll.current) return;
    const box = marqueeBox(
      drag.origin,
      contentPoint(scroll.current, drag.pointer.x, drag.pointer.y),
    );
    setMarquee(box);
    const ids = mergeSelection(
      drag.base,
      clipsInMarquee(tracks, box, ppf, latest.current.heights, latest.current.below),
    );
    const key = ids.join('\n');
    if (key === shown) return;
    shown = key;
    onSelected(ids);
  };
}

type DragSession = {
  event: React.PointerEvent<HTMLElement>;
  latest: Latest;
  setMarquee: (box: MarqueeBox | null) => void;
  cleanup: MutableRefObject<() => void>;
  onClick: () => void;
};

/** Window listeners for one box drag: threshold, live selection, release and Escape. */
function listenToDrag(
  session: DragSession,
  drag: { pointer: Point; update: () => void; follow: (x: number) => void; end: () => void },
  signal: AbortSignal,
) {
  const { event, latest, onClick } = session;
  const previous = latest.current.selected;
  let dragging = false;
  const move = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return;
    const travel = Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY);
    dragging ||= travel >= marqueeThreshold;
    if (!dragging) return;
    Object.assign(drag.pointer, { x: e.clientX, y: e.clientY });
    drag.update();
    drag.follow(e.clientX);
  };
  const finish = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return;
    drag.end();
    if (!dragging && e.type === 'pointerup') onClick();
  };
  const cancel = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    drag.end();
    if (dragging) latest.current.onSelected(previous);
  };
  window.addEventListener('pointermove', move, { signal });
  window.addEventListener('pointerup', finish, { signal });
  window.addEventListener('pointercancel', finish, { signal });
  window.addEventListener('blur', drag.end, { signal });
  window.addEventListener('keydown', cancel, { signal, capture: true });
}

/** Begins a box drag from a press on empty timeline space. */
function startBoxDrag(session: DragSession, host: HTMLElement) {
  const { event, latest, setMarquee, cleanup } = session;
  const { pointerId } = event;
  const target = event.target as Element;
  const additive = event.ctrlKey || event.metaKey || event.shiftKey;
  const pointer = { x: event.clientX, y: event.clientY };
  const origin = contentPoint(host, pointer.x, pointer.y);
  const base = additive ? latest.current.selected : [];
  const update = boxSelector(latest, { origin, pointer, base }, setMarquee);
  const edge = edgeScroller(latest.current.scroll, (x) => {
    pointer.x = x;
    update();
  });
  const listeners = new AbortController();
  const end = () => {
    listeners.abort();
    edge.stop();
    setMarquee(null);
    cleanup.current = () => {};
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
  };
  cleanup.current = end;
  target.setPointerCapture(pointerId);
  listenToDrag(session, { pointer, update, follow: edge.follow, end }, listeners.signal);
}

/**
 * Click-and-drag box selection on empty timeline space. A press that never
 * travels past the threshold runs `onClick` instead, so lane clicks keep
 * selecting tracks. Ctrl/Shift keeps the earlier clip selection; Escape
 * cancels the box and restores it.
 */
export function useMarqueeSelection(options: MarqueeOptions) {
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), [options.projectId]);

  function startMarquee(event: React.PointerEvent<HTMLElement>, onClick: () => void) {
    const host = latest.current.scroll.current;
    if (event.button !== 0 || !host) return onClick();
    cleanup.current();
    startBoxDrag({ event, latest, setMarquee, cleanup, onClick }, host);
  }

  return { marquee, startMarquee };
}
