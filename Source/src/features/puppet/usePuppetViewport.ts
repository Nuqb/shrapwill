import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';

const initial = { zoom: 1, x: 0, y: 0 };
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
export const maxPuppetZoom = 32;

export function usePuppetViewport(expanded: boolean, image: RefObject<HTMLImageElement | null>) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [photo, setPhoto] = useState({ w: 0, h: 0 });
  const [view, setView] = useState(initial);
  const [hand, setHand] = useState(false);
  const space = useRef(false);
  const pan = useRef<{ id: number; x: number; y: number; originX: number; originY: number } | null>(
    null,
  );
  const fit = Math.min(size.w / (photo.w || 1), size.h / (photo.h || 1));
  const width = photo.w * fit * view.zoom,
    height = photo.h * fit * view.zoom;
  const offset = (n: number, content: number, space: number) => {
    const limit = Math.max(0, (content - space) / 2);
    return clamp(n, -limit, limit);
  };
  const x = offset(view.x, width, size.w),
    y = offset(view.y, height, size.h);
  const loaded = () => {
    const img = image.current;
    if (img) setPhoto({ w: img.naturalWidth, h: img.naturalHeight });
  };
  useLayoutEffect(() => {
    const el = frame.current;
    if (!expanded || !el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const keys = (e: KeyboardEvent) => {
      if (
        e.code !== 'Space' ||
        !(
          el.contains(e.target as Node) ||
          e.target === el.closest('dialog') ||
          (el.matches(':hover') &&
            !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement))
        )
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      space.current = e.type === 'keydown';
    };
    const release = () => {
      space.current = false;
    };
    const keyup = (e: KeyboardEvent) => {
      if (e.code === 'Space') release();
    };
    window.addEventListener('keydown', keys, true);
    window.addEventListener('keyup', keyup, true);
    window.addEventListener('blur', release);
    return () => {
      observer.disconnect();
      window.removeEventListener('keydown', keys, true);
      window.removeEventListener('keyup', keyup, true);
      window.removeEventListener('blur', release);
    };
  }, [expanded]);
  function zoomAt(factor: number, anchorX = 0, anchorY = 0) {
    setView((old) => {
      const zoom = clamp(old.zoom * factor, 1, maxPuppetZoom);
      const ratio = zoom / old.zoom;
      const w = photo.w * fit * old.zoom,
        h = photo.h * fit * old.zoom;
      const next = (position: number, length: number, available: number, anchor: number) =>
        offset(
          anchor + (offset(position, length, available) - anchor) * ratio,
          length * ratio,
          available,
        );
      return { zoom, x: next(old.x, w, size.w, anchorX), y: next(old.y, h, size.h, anchorY) };
    });
  }
  useLayoutEffect(() => {
    const el = frame.current;
    if (!expanded || !el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.buttons) return;
      const r = el.getBoundingClientRect();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1);
      zoomAt(
        Math.exp(-clamp(delta, -400, 400) * 0.0025),
        e.clientX - r.left - r.width / 2,
        e.clientY - r.top - r.height / 2,
      );
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [expanded, fit, photo.w, photo.h, size.w, size.h]);
  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.target instanceof Element && e.target.closest('.puppet-draw-hint')) return;
    if (
      !expanded ||
      pan.current ||
      !(e.button === 1 || (e.button === 0 && (hand || space.current)))
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, originX: x, originY: y };
  }
  function move(e: PointerEvent) {
    const drag = pan.current;
    if (drag?.id !== e.pointerId) return;
    e.stopPropagation();
    setView({
      zoom: view.zoom,
      x: offset(drag.originX + e.clientX - drag.x, width, size.w),
      y: offset(drag.originY + e.clientY - drag.y, height, size.h),
    });
  }
  function end(e: PointerEvent) {
    if (pan.current?.id !== e.pointerId) return;
    e.stopPropagation();
    pan.current = null;
  }
  return {
    frame,
    loaded,
    zoom: view.zoom,
    zoomAt,
    reset: () => setView(initial),
    hand,
    setHand,
    style: expanded
      ? { width, height, left: (size.w - width) / 2 + x, top: (size.h - height) / 2 + y }
      : undefined,
    handlers: {
      onPointerDownCapture: start,
      onPointerMoveCapture: move,
      onPointerUpCapture: end,
      onPointerCancelCapture: end,
      onLostPointerCapture: end,
    },
  };
}
