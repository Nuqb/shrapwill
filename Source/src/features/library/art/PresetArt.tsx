import { useEffect, useRef } from 'react';
import type { Properties } from '../../../types';
import { paintArt } from './renderer';
import { hoverFrame } from './timing';
import { samplePhoto } from './samplePhotos';
type ArtOptions = {
  sampleKey?: string;
  photo?: string;
  kind?: string;
  settings?: Partial<Properties>;
  active: boolean;
  duration?: number;
  stillFrame?: number;
  /** Called once a hovered tile has drawn its first frame. */
  onPainted?: () => void;
};
type AnimationOptions = Omit<ArtOptions, 'photo'>;
/** Paints one frame: true when drawn, false while its inputs load, null when it cannot be. */
function paintFrame(
  canvas: HTMLCanvasElement,
  options: AnimationOptions & { frame: number; duration: number; still: boolean },
  photo?: HTMLCanvasElement,
) {
  const { sampleKey, kind, settings: props, frame, duration, still } = options;
  try {
    return paintArt(canvas, { sampleKey, kind, props, frame, duration, still }, photo);
  } catch {
    canvas.dataset.unavailable = 'true';
    return null;
  }
}
function animateArt(
  canvas: HTMLCanvasElement,
  options: AnimationOptions,
  photo?: HTMLCanvasElement,
) {
  let request = 0,
    lastFrame = -1,
    pendingFrame: number | null = null,
    offset = 0,
    lastTime = performance.now(),
    announced = false;
  const started = lastTime,
    duration = options.duration ?? (options.kind ? 2 : 5),
    reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const draw = (time: number) => {
    if (pendingFrame !== null) offset += time - lastTime;
    lastTime = time;
    const moving = options.active && !reduced.matches;
    const frame =
      pendingFrame ??
      (!moving ? options.stillFrame : undefined) ??
      hoverFrame(time - started - offset, duration, moving);
    const painted =
      frame === lastFrame ||
      paintFrame(canvas, { ...options, frame, duration, still: !moving }, photo);
    pendingFrame = painted === false ? frame : null;
    if (painted && frame !== lastFrame) {
      lastFrame = frame;
      if (options.active && !announced) {
        announced = true;
        options.onPainted?.();
      }
    }
    if (pendingFrame !== null || moving) request = requestAnimationFrame(draw);
  };
  draw(started);
  return () => cancelAnimationFrame(request);
}
type LiveOptions = { current: Pick<ArtOptions, 'active' | 'onPainted'> };
type SceneOptions = Omit<ArtOptions, 'active' | 'onPainted'>;
/**
 * Paints `canvas` while it is visible. The sample photo is decoded once; `start` restarts
 * the animation with the current hover state without reloading anything.
 */
function artController(canvas: HTMLCanvasElement, scene: SceneOptions, live: LiveOptions) {
  const { photo, stillFrame, ...options } = scene;
  let stop = () => {},
    visible = false,
    disposed = false,
    loading = false,
    source: HTMLCanvasElement | undefined;
  const start = () => {
    stop();
    if (!visible || (photo && !source)) return;
    const { active, onPainted } = live.current;
    const still = photo ? stillFrame : undefined;
    stop = animateArt(canvas, { ...options, active, onPainted, stillFrame: still }, source);
  };
  const showPhoto = (url: string) => {
    loading = true;
    samplePhoto(url, canvas.width, canvas.height)
      .then((scaled) => {
        if (disposed) return;
        source = scaled;
        canvas.getContext('2d')?.drawImage(scaled, 0, 0);
        start();
      })
      .catch(() => {
        if (!disposed) canvas.dataset.unavailable = 'true';
      });
  };
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) stop();
    else if (photo && !source) {
      if (!loading) showPhoto(photo);
    } else start();
  });
  observer.observe(canvas);
  return {
    start,
    dispose() {
      disposed = true;
      observer.disconnect();
      stop();
    },
  };
}
export function PresetArt({
  kind,
  settings,
  active,
  duration,
  sampleKey,
  photo,
  stillFrame,
  onPainted,
}: ArtOptions) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Hovering only restarts the animation; the observer and the decoded photo are kept.
  const live = useRef({ active, onPainted });
  live.current = { active, onPainted };
  const restart = useRef(() => {});
  useEffect(() => {
    if (!ref.current) return;
    const scene = { kind, settings, duration, sampleKey, photo, stillFrame };
    const controller = artController(ref.current, scene, live);
    restart.current = controller.start;
    return () => {
      controller.dispose();
      restart.current = () => {};
    };
  }, [kind, settings, duration, sampleKey, photo, stillFrame]);
  useEffect(() => restart.current(), [active]);
  return <canvas ref={ref} width={128} height={72} aria-hidden="true" />;
}
