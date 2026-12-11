import { useLayoutEffect, useRef } from 'react';
import { fpsOf, type Clip } from '../../types';
import { usePreview } from './context';
import { valueAt } from './keyframes';

function pathFor(clip: Clip, duration: number) {
  const { x, y, keyframes } = clip.props;
  const times = [
    ...new Set([...(keyframes?.x ?? []), ...(keyframes?.y ?? [])].map((key) => key.at)),
  ]
    .filter((time) => time >= 0 && time <= duration)
    .sort((a, b) => a - b);
  if (times.length < 2) return null;
  const pointAt = (time: number): [number, number] => [
    valueAt(keyframes?.x, time) ?? x,
    valueAt(keyframes?.y, time) ?? y,
  ];
  const samples = times.flatMap((time, index) => {
    const end = times[index + 1];
    if (end === undefined) return [pointAt(time)];
    return [0, 0.25, 0.5, 0.75].map((fraction) => pointAt(time + (end - time) * fraction));
  });
  return { samples, markers: times.map(pointAt) };
}

function drawPath(
  canvas: HTMLCanvasElement,
  path: NonNullable<ReturnType<typeof pathFor>>,
  scale: number,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const place = ([x, y]: [number, number]): [number, number] => [
    canvas.width / 2 + x * scale,
    canvas.height / 2 + y * scale,
  ];
  const accent = getComputedStyle(canvas).getPropertyValue('--accent').trim() || '#ff9b45';
  ctx.beginPath();
  ctx.moveTo(...place(path.samples[0]));
  for (const point of path.samples.slice(1)) ctx.lineTo(...place(point));
  ctx.strokeStyle = '#17191f';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = accent;
  for (const point of path.markers) {
    ctx.beginPath();
    ctx.arc(...place(point), 4, 0, 2 * Math.PI);
    ctx.fill();
  }
}

export function MotionPathOverlay() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { selectedClipId, plan, playing, source, fps, frame } = usePreview();
  const rc = plan?.clips.find(
    ({ clip }) =>
      clip.id === selectedClipId &&
      clip.props.video?.pathCurve &&
      frame >= clip.start &&
      frame < clip.start + clip.duration,
  );
  const visible = !!plan && !!rc && !playing && !source;
  const scale = plan ? Math.min(1, 960 / Math.max(plan.width, plan.height)) : 1;
  const clip = visible ? rc.clip : undefined;
  const rate = fpsOf(fps);
  useLayoutEffect(() => {
    const host = canvas.current;
    if (!host || !clip) return;
    const path = pathFor(clip, clip.duration / rate);
    if (path) drawPath(host, path, scale);
    else host.getContext('2d')?.clearRect(0, 0, host.width, host.height);
  }, [clip, rate, scale, plan?.width, plan?.height]);
  return (
    clip &&
    plan && (
      <canvas
        ref={canvas}
        className="motion-path-overlay"
        data-testid="motion-path"
        aria-hidden="true"
        width={Math.max(1, Math.round(plan.width * scale))}
        height={Math.max(1, Math.round(plan.height * scale))}
      />
    )
  );
}
