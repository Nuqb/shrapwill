import type { LibraryDrag, LibraryItem, DropTarget } from './types';

export function targetAt(item: LibraryItem, x: number, y: number): DropTarget | null {
  const hit = document.elementFromPoint(x, y);
  const lane = hit?.closest<HTMLElement>('.track-lane');
  const row = lane?.closest<HTMLElement>('.track-row');
  const ppf = Number(lane?.dataset.ppf);
  if (!lane || !row || !ppf) return null;
  const frame = Math.max(0, Math.round((x - lane.getBoundingClientRect().left) / ppf));
  // A template always lands on tracks of its own, whichever lane the pointer is over.
  if (item.type === 'template') return { trackId: '', frame, ppf, newTrack: true };
  if (row.dataset.locked === 'true') return null;
  if (row.dataset.kind === 'text')
    return item.type === 'title' ? { trackId: row.dataset.track!, frame, ppf } : null;
  const audio = row.dataset.kind === 'audio' && (item.kind === 'audio' || item.hasAudio);
  if (!audio && !(row.dataset.kind === 'video' && item.kind === 'video')) return null;
  const clip = item.type === 'effect' ? hit?.closest<HTMLElement>('.timeline-clip') : null;
  if (clip?.classList.contains('effect-clip')) return null;
  if (item.type === 'effect' && !clip && !item.id) return null;
  return {
    trackId: row.dataset.track!,
    frame,
    ppf,
    ...(clip && { clipId: clip.dataset.clipId }),
  };
}

interface SessionOptions {
  event: React.PointerEvent;
  item: LibraryItem;
  update: (drag: LibraryDrag | null) => void;
  drop: (target: DropTarget) => void;
  moved: () => void;
  /** Adjusts a raw drop position, e.g. to snap it to the playhead. */
  resolve: (target: DropTarget) => DropTarget;
}

export function startPointerSession(options: SessionOptions) {
  const { event, item, update, drop, moved, resolve } = options;
  const targetFor = (x: number, y: number) => {
    const target = targetAt(item, x, y);
    return target && resolve(target);
  };
  const { clientX: originX, clientY: originY, pointerId } = event;
  const host = event.currentTarget;
  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  let dragging = false;
  function move(e: PointerEvent) {
    if (e.pointerId !== pointerId) return;
    if (!dragging && Math.hypot(e.clientX - originX, e.clientY - originY) < 6) return;
    host.setPointerCapture(pointerId);
    dragging = true;
    moved();
    e.preventDefault();
    update({ item, x: e.clientX, y: e.clientY, target: targetFor(e.clientX, e.clientY) });
  }
  function cleanup() {
    if (host.hasPointerCapture(pointerId)) host.releasePointerCapture(pointerId);
    lifetime.abort();
    update(null);
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== pointerId) return;
    const target = dragging ? targetFor(e.clientX, e.clientY) : null;
    cleanup();
    if (target) drop(target);
  }
  function key(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    cleanup();
  }
  window.addEventListener('pointermove', move, { ...listen, passive: false });
  window.addEventListener('pointerup', up, listen);
  window.addEventListener('pointercancel', cleanup, listen);
  window.addEventListener('blur', cleanup, listen);
  window.addEventListener('keydown', key, { ...listen, capture: true });
  return cleanup;
}
