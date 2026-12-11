import { usePlayheadSeek } from './usePlayheadSeek';
import { useMarqueeSelection } from './useMarqueeSelection';
import { closeGapEdit, gapAt, type TrackGap } from './gaps';
import { startClipGesture } from './clipGesture';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { gestureTracks, linkedClipIds, type Gesture } from '../../timelineGesture';
import type { Track, Clip } from '../../types';
import { durationOf, fpsOf } from '../../types';
import type { Props, ContextMenu } from './types';
import { head, laneHeight, rulerHeight } from './constants';
import {
  keyframeMarkerSize,
  timelineBounds,
  snapPlayhead,
  zoomAnchorScroll,
  frameAtPointer,
} from './geometry';
import { readZoomAnchor } from '../../services/timelineZoom';
import { useKeyframeSelection } from './useKeyframeSelection';
import { useKeyframeStore } from '../keyframes/keyframeStore';
import { keyframeRowsFor, rowsBelow } from './keyframeLanes/layout';
import { useFocusedKeyframeDelete } from './keyframeLanes/useFocusedKeyframeDelete';
export function useTimeline({
  onExportRange,
  selectedTracks,
  onSelectedTracks,
  onMagneticChange,
  project,
  frame,
  onFrame,
  selected,
  onSelected,
  edit,
  addMedia,
  addTitle,
  onAutoCaptions,
  split,
  remove,
  detach,
  replaceMedia,
  tool,
  onToolChange,
  snap,
  onSnapChange,
  controls,
  onDraft,
}: Props) {
  const scroll = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1),
    [hoverFrame, setHoverFrame] = useState<number | null>(null),
    [scrollX, setScrollX] = useState(0),
    [width, setWidth] = useState(900),
    [gesture, setGesture] = useState<Gesture | null>(null),
    [trackMenu, setTrackMenu] = useState(false);
  const latest = useRef({ project, selected, zoom, snap, frame });
  latest.current = { project, selected, zoom, snap, frame };
  const [context, setContext] = useState<ContextMenu | null>(null);
  const { selectedKeyframe, selectKeyframe } = useKeyframeSelection(project, edit);
  useFocusedKeyframeDelete(project, edit);
  const { view: keyframeView, visibility: keyframeVisibility, rowsAlways } = useKeyframeStore();
  const [rangeStart, setRangeStart] = useState<number | null>(null);
  const [gap, setGap] = useState<TrackGap | null>(null);
  const [renamingTrack, setRenamingTrack] = useState<string | null>(null);
  // Track IDs whose audio the Normalize audio dialog is evening out.
  const [normalizing, setNormalizing] = useState<string[] | null>(null);
  // Any edit can move the clips around a highlighted gap, so it is dropped.
  useEffect(() => setGap(null), [project]);
  const contextHost = useRef<HTMLDivElement>(null),
    cleanupGesture = useRef<() => void>(() => {}),
    committing = useRef(false);
  const visibleTracks = gestureTracks(project, gesture);
  const movingIds = new Set(
    gesture ? linkedClipIds(project, gesture.edge === 'move' ? gesture.ids : [gesture.id]) : [],
  );
  useEffect(() => {
    setContext(null);
    setGesture(null);
    setRenamingTrack(null);
    setRangeStart(null);
    return () => cleanupGesture.current();
  }, [project.id]);
  useEffect(() => {
    if (!context) return;
    contextHost.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const outside = (e: PointerEvent) => {
      if (!contextHost.current?.contains(e.target as Node)) setContext(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setContext(null);
        return;
      }
      // Left/Right move like Up/Down so a row of icon buttons is reachable too.
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key))
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const buttons = [
        ...(contextHost.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ||
          []),
      ];
      if (!buttons.length) return;
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? buttons.length - 1
            : (at + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + buttons.length) %
              buttons.length
      ].focus();
    };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', key, true);
    };
  }, [context]);
  function selectTrack(id: string, additive: boolean) {
    onSelectedTracks(
      additive
        ? selectedTracks.includes(id)
          ? selectedTracks.filter((x) => x !== id)
          : [...selectedTracks, id]
        : [id],
    );
  }
  function trackPointerDown(e: React.PointerEvent<HTMLElement>, t: Track) {
    if (e.button !== 0 || committing.current) return;
    const target = e.target as Element;
    if (target.closest('button,[role="button"],input,select,textarea,a')) return;
    e.preventDefault();
    setContext(null);
    setGap(null);
    const additive = e.ctrlKey || e.metaKey;
    const lane = target.closest('.track-lane');
    if (tool !== 'select' || !lane) return selectTrack(t.id, additive);
    startMarquee(e, () => selectTrack(t.id, additive));
  }
  function doubleClickLane(e: React.MouseEvent<HTMLElement>, t: Track) {
    if (tool !== 'select' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if ((e.target as Element).closest('[data-clip-id],button')) return;
    const frame = (e.clientX - e.currentTarget.getBoundingClientRect().left) / ppf;
    const found = gapAt(t, frame);
    if (!found) return;
    onSelected([]);
    setGap(found);
  }
  function closeGap(t: Track, target: TrackGap) {
    const op = closeGapEdit(t, target);
    setGap(null);
    if (op) void edit(op);
  }
  /** Empty space below the last track also starts a box selection. */
  function contentPointerDown(e: React.PointerEvent<HTMLElement>) {
    if (e.target !== e.currentTarget || e.button !== 0 || committing.current) return;
    if (tool !== 'select' || e.nativeEvent.offsetX < head) return;
    e.preventDefault();
    setContext(null);
    setGap(null);
    startMarquee(e, () => {});
  }
  function trackContext(e: React.MouseEvent, t: Track) {
    e.preventDefault();
    e.stopPropagation();
    const ids = selectedTracks.includes(t.id) ? selectedTracks : [t.id];
    onSelectedTracks(ids);
    setContext({
      kind: 'tracks',
      trackId: t.id,
      ids,
      x: Math.min(e.clientX, innerWidth - 265),
      y: Math.min(e.clientY, innerHeight - 290),
    });
  }
  function clipContext(e: React.MouseEvent, c: Clip) {
    e.preventDefault();
    e.stopPropagation();
    const ids = selected.includes(c.id) ? selected : [c.id];
    onSelected(ids);
    setContext({
      kind: 'clips',
      ids,
      x: Math.min(e.clientX, innerWidth - 265),
      y: Math.min(e.clientY, innerHeight - 255),
    });
  }
  const mainTrack = [...project.tracks].reverse().find((t) => t.kind === 'video');
  const fps = fpsOf(project.fps),
    pps = 45 * zoom,
    ppf = pps / fps,
    total = durationOf(project);
  const { length, fitZoom, minZoom, maxZoom } = timelineBounds(project, width);
  const previousExtent = useRef({ id: '', total: 0, fitZoom: 0, width: 0 });
  const viewport = Math.max(1, width - head - 16);
  const draftEnd = gesture ? gesture.origin.start + gesture.origin.duration + gesture.delta : 0;
  const timelineWidth = Math.max(
    viewport,
    length * pps,
    gesture ? Math.max(viewport, draftEnd * ppf) + viewport / 2 : 0,
  );
  const [heights, setHeights] = useState<Record<string, number>>({});
  const keyframeRows = keyframeRowsFor(project, selected, keyframeView, rowsAlways);
  const below = rowsBelow(keyframeRows);
  const totalHeight = Math.max(
    190,
    visibleTracks.reduce((sum, track) => sum + laneHeight(track, heights), 0) +
      rulerHeight +
      keyframeRows.reduce((sum, rows) => sum + rows.height, 0),
  );
  useEffect(() => {
    if (!scroll.current) return;
    const r = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    r.observe(scroll.current);
    return () => r.disconnect();
  }, []);
  const zoomScroll = useRef<number | null>(null);
  /** Zooms around the playhead: it keeps its screen position (or is centred if off screen). */
  const changeZoom = (n: number, anchor = frame) => {
    const next = Math.min(maxZoom, Math.max(minZoom, n));
    const host = scroll.current;
    if (next === zoom || !host) return setZoom(next);
    zoomScroll.current = zoomAnchorScroll({
      frame: anchor,
      ppf,
      nextPpf: (45 * next) / fps,
      scrollLeft: host.scrollLeft,
      lane: width - head,
    });
    setZoom(next);
  };
  /** Ctrl + wheel zoom, around the pointer or the playhead as chosen in Settings › Timeline. */
  const wheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const host = e.currentTarget;
    const view = { left: host.getBoundingClientRect().left, scrollLeft: host.scrollLeft, ppf };
    const pointer = readZoomAnchor() === 'pointer' ? frameAtPointer(e.clientX, view) : null;
    changeZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), pointer ?? frame);
  };
  useLayoutEffect(() => {
    const host = scroll.current;
    if (zoomScroll.current === null || !host) return;
    host.scrollLeft = zoomScroll.current;
    zoomScroll.current = null;
    setScrollX(host.scrollLeft);
  }, [zoom]);
  useEffect(() => {
    const previous = previousExtent.current;
    const fitNewContent = previous.id !== project.id || (previous.total === 0 && total > 0);
    previousExtent.current = { id: project.id, total, fitZoom, width };
    setZoom((value) =>
      fitNewContent || (width !== previous.width && value === previous.fitZoom)
        ? fitZoom
        : Math.min(maxZoom, Math.max(minZoom, value)),
    );
    const host = scroll.current;
    if (host) {
      host.scrollLeft = Math.min(host.scrollLeft, Math.max(0, timelineWidth + head - width));
      setScrollX(host.scrollLeft);
    }
  }, [fitZoom, minZoom, maxZoom, timelineWidth, width, project.id, total]);
  useImperativeHandle(
    controls,
    () => ({
      revealFrame: (target: number) => {
        const host = scroll.current;
        if (!host) return;
        const lane = host.clientWidth - head;
        const x = target * ppf;
        if (x < host.scrollLeft + 12 || x > host.scrollLeft + lane - 12)
          host.scrollLeft = Math.max(0, x - lane / 2);
      },
      zoomIn: () => changeZoom(zoom * 1.3),
      zoomOut: () => changeZoom(zoom / 1.3),
      fit: () => changeZoom(fitZoom),
      trackMenu: () => setTrackMenu((v) => !v),
    }),
    [zoom, width, total, fps, frame],
  );
  function start(e: React.PointerEvent, c: Clip, t: Track, edge: Gesture['edge']) {
    setGap(null);
    startClipGesture(
      {
        project,
        selected,
        tool,
        onToolChange,
        edit,
        onSelected,
        onFrame,
        ppf,
        latest,
        committing,
        cleanupGesture,
        scroll,
        setGesture,
        setContext,
      },
      { event: e, clip: c, track: t, edge },
    );
  }
  const { marquee, startMarquee } = useMarqueeSelection({
    scroll,
    tracks: visibleTracks,
    heights,
    below,
    ppf,
    selected,
    onSelected,
    projectId: project.id,
  });
  const seek = usePlayheadSeek({
    scroll,
    ppf,
    onFrame,
    projectId: project.id,
    resolveFrame: (n) => Math.min(total, snap ? snapPlayhead(project, n, ppf) : n),
  });
  const interval =
    pps > 10
      ? pps > 140
        ? 1
        : pps > 55
          ? 2
          : pps > 24
            ? 5
            : 10
      : Math.max(30, Math.ceil(70 / pps / 30) * 30);
  const firstTick = Math.floor(Math.max(0, scrollX - head) / pps / interval);
  const lastTick = Math.min(
    Math.floor(timelineWidth / pps / interval),
    Math.ceil((scrollX + width) / pps / interval),
  );
  return {
    selected,
    width,
    start,
    clipContext,
    onSelected,
    fps,
    ppf,
    tool,
    project,
    movingIds,
    selectedTracks,
    selectTrack,
    mainTrack,
    edit,
    timelineWidth,
    setHoverFrame,
    scrollX,
    total,
    gesture,
    trackPointerDown,
    doubleClickLane,
    renamingTrack,
    setRenamingTrack,
    normalizing,
    setNormalizing,
    contentPointerDown,
    marquee,
    gap,
    closeGap,
    trackContext,
    scroll,
    addMedia,
    addTitle,
    onAutoCaptions,
    setTrackMenu,
    trackMenu,
    changeZoom,
    wheelZoom,
    zoom,
    fitZoom,
    minZoom,
    maxZoom,
    onToolChange,
    split,
    remove,
    length,
    detach,
    replaceMedia,
    snap,
    onSnapChange,
    onMagneticChange,
    seek,
    frame,
    onFrame,
    lastTick,
    firstTick,
    interval,
    pps,
    contextHost,
    onExportRange,
    rangeStart: rangeStart !== null && rangeStart <= total ? rangeStart : null,
    setRangeStart,
    context,
    setContext,
    setScrollX,
    totalHeight,
    heights,
    setHeights,
    visibleTracks,
    hoverFrame,
    selectedKeyframe,
    selectKeyframe,
    keyframeRows,
    keyframeView,
    keyframeVisibility,
    markerSize: keyframeMarkerSize(zoom),
    onDraft,
  };
}
