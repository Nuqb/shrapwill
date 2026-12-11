import { usePreviewFullscreen } from './usePreviewFullscreen';
import { isRenderedSource } from '../../types';
import { useAudioActivation } from './useAudioActivation';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RenderPlan } from '../../types';
import { playbackPosition } from './playbackClock';
import type { Props } from './types';
import { Compositor } from './Compositor';
import { usePreviewMedia } from './usePreviewMedia';
import { requestMediaFallback } from './mediaFailures';
import { PreviewMediaContext } from './previewMediaAccess';
import {
  clampPlaybackSpeed,
  readPlaybackSpeed,
  savePlaybackSpeed,
} from '../../services/playbackSpeed';
export function usePreview({
  plan,
  selectedClipId,
  frame,
  onFrame,
  timelineSeek,
  playing,
  onPlaying,
  fps,
  quality,
  onQuality,
  source,
  onClearSource,
  onNeedMedia,
  interaction,
}: Props) {
  const access = useContext(PreviewMediaContext);
  const previewRequest = isRenderedSource(source) ? source.requestId : '';
  const comparing = source?.kind === 'preset' && source.presetKind === 'filter';
  const [comparison, setComparison] = useState(0.5);
  const canvas = useRef<HTMLCanvasElement>(null),
    renderer = useRef<Compositor | null>(null),
    latest = useRef({ plan, frame, playing, rate: 1 });
  const [muted, setMuted] = useState(false),
    [error, setError] = useState(''),
    [audioStatus, setAudioStatus] = useState(''),
    [volume, setVolume] = useState(1),
    [audioLevel, setAudioLevel] = useState(0),
    [rate, setRate] = useState(readPlaybackSpeed);
  const container = useRef<HTMLElement>(null);
  useAudioActivation(renderer);
  const fullscreen = usePreviewFullscreen(container);
  const clock = useRef({ frame, time: performance.now(), rate });
  /** Restarts the playback clock at `at`, at the current player speed. */
  const anchor = (at: number) => {
    clock.current = { frame: at, time: performance.now(), rate: latest.current.rate };
  };
  latest.current = { plan, frame, playing, rate };
  useLayoutEffect(() => {
    if (timelineSeek) anchor(timelineSeek.frame);
  }, [timelineSeek]);
  const hasClips = !!plan?.clips.length;
  useLayoutEffect(() => {
    if (!access) return;
    const reader = {
      frame: (id: string, path: string, time: number) =>
        renderer.current?.mediaFrame(id, path, time),
      image: (id: string) => renderer.current?.imageForSelection(id),
    };
    access.current = reader;
    return () => {
      if (access.current === reader) access.current = null;
    };
  }, [access]);
  useEffect(() => {
    if (!hasClips || renderer.current || !canvas.current) return;
    try {
      renderer.current = new Compositor(canvas.current);
    } catch (e) {
      setError(String(e));
    }
  }, [hasClips]);
  useEffect(() => {
    return () => {
      renderer.current?.destroy();
      renderer.current = null;
    };
  }, []);
  useEffect(() => {
    anchor(frame);
    if (playing) renderer.current?.resume();
  }, [playing, previewRequest, hasClips]);
  useEffect(() => {
    setComparison(0.5);
  }, [source?.kind === 'preset' ? source.presetKey : source?.kind]);
  useEffect(() => {
    if (!renderer.current) return;
    renderer.current.comparison = comparing ? comparison : null;
    renderer.current.dirty++;
  }, [comparing, comparison, hasClips]);
  useEffect(() => {
    let req = 0,
      lastEmit = 0,
      lastMeter = 0;
    let previous: {
      frame: number;
      plan: RenderPlan | null;
      dirty: number;
      playing: boolean;
    } | null = null;
    const draw = () => {
      const s = latest.current;
      const now = performance.now();
      const { frame: f, ended } = playbackPosition({ state: s, clock: clock.current, now, fps });
      // A speed change carries on from the frame on screen instead of jumping.
      if (clock.current.rate !== s.rate) clock.current = { frame: f, time: now, rate: s.rate };
      if (ended) onPlaying(false);
      if (s.playing && s.plan && (ended || now - lastEmit > 28)) {
        onFrame(f);
        lastEmit = now;
      }
      const r = renderer.current;
      if (
        s.plan &&
        r &&
        (!previous ||
          previous.frame !== f ||
          previous.plan !== s.plan ||
          previous.dirty !== r.dirty ||
          previous.playing !== s.playing)
      ) {
        r.draw(s.plan, f, { playing: s.playing, muted, volume, quality, rate: s.rate });
        requestMediaFallback(r, onNeedMedia);
        const status = r.audioStatus();
        setAudioStatus(status === 'Preparing audio effects…' ? status : '');
        setError(r.error || (status === 'Preparing audio effects…' ? '' : status));
        previous = { frame: f, plan: s.plan, dirty: r.dirty, playing: s.playing };
      }
      if (!s.plan) r?.pause();
      if (now - lastMeter > 75) {
        setAudioLevel(s.playing && r ? r.sound.level() : 0);
        lastMeter = now;
      }
      req = requestAnimationFrame(draw);
    };
    req = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(req);
  }, [fps, muted, volume, onFrame, onPlaying, quality, onNeedMedia]);
  useEffect(() => {
    if (!playing) anchor(frame);
  }, [plan, frame, playing]);
  const changeRate = (next: number) => {
    const speed = clampPlaybackSpeed(next);
    setRate(speed);
    savePlaybackSpeed(speed);
  };
  usePreviewMedia({ plan, frame, source, onNeedMedia });
  const togglePlayback = () => {
    if (!plan?.duration) return;
    if (!playing) {
      renderer.current?.resume();
      if (frame >= plan.duration - 1) onFrame(0);
    }
    onPlaying(!playing);
  };
  const rangeKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== ' ' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    event.preventDefault();
    if (!event.repeat) togglePlayback();
  };
  const seek = (n: number) => {
    onPlaying(false);
    onFrame(Math.max(0, Math.min((plan?.duration || 1) - 1, n)));
  };
  return {
    interaction,
    selectedClipId,
    source,
    comparison,
    setComparison,
    onClearSource,
    onNeedMedia,
    quality,
    onQuality,
    canvas,
    container,
    fullscreen,
    volume,
    setVolume,
    audioLevel,
    audioStatus,
    plan,
    error,
    frame,
    fps,
    seek,
    playing,
    togglePlayback,
    rangeKeyDown,
    onFrame,
    onPlaying,
    muted,
    setMuted,
    rate,
    changeRate,
  };
}
