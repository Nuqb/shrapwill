import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { PinCutout, PuppetPin } from './rig';

type Point = [number, number];
export function CutoutGuide({
  pin,
  position,
  aspect,
}: {
  pin: PuppetPin;
  position: { x: number; y: number };
  aspect: number;
}) {
  const cutout = pin.cutout!;
  const [px, py] = cutout.pivot;
  const angle =
    Math.atan2(position.y - py, (position.x - px) * aspect) -
    Math.atan2(pin.y - py, (pin.x - px) * aspect);
  function project([x, y]: Point) {
    const vx = (x - pin.x) * aspect,
      vy = y - pin.y;
    return [
      position.x + (Math.cos(angle) * vx - Math.sin(angle) * vy) / aspect,
      position.y + Math.sin(angle) * vx + Math.cos(angle) * vy,
    ].join(',');
  }
  return (
    <svg
      aria-hidden="true"
      className="puppet-cutout-guide"
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
    >
      <polygon points={cutout.points.map(project).join(' ')} />
    </svg>
  );
}
function area(points: Point[]) {
  return (
    Math.abs(
      points.reduce((sum, p, i) => {
        const q = points[(i + 1) % points.length];
        return sum + p[0] * q[1] - q[0] * p[1];
      }, 0),
    ) / 2
  );
}
export function CutoutTrace({
  pin,
  host,
  finish,
  cancel,
}: {
  pin: PuppetPin;
  host: HTMLElement | null;
  finish: (cutout: PinCutout) => void;
  cancel: () => void;
}) {
  const [points, setPoints] = useState<Point[]>([]);
  const [pivot, setPivot] = useState(false);
  const [hover, setHover] = useState<Point | null>(null);
  function point(e: React.PointerEvent<SVGSVGElement>): Point {
    const rect = e.currentTarget.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    ];
  }
  const hint = (
    <div className="puppet-draw-hint cutout-hint" onPointerDown={(e) => e.stopPropagation()}>
      <span>
        {pivot
          ? 'Click the neck joint to set the pivot.'
          : 'Click around the silhouette, including the hair and chin.'}
      </span>
      {!pivot && (
        <>
          <button disabled={!points.length} onClick={() => setPoints(points.slice(0, -1))}>
            Back one point
          </button>
          <button
            disabled={points.length < 3 || area(points) < 1e-7}
            onClick={() => setPivot(true)}
          >
            Close outline
          </button>
        </>
      )}
      <button onClick={cancel}>Cancel</button>
    </div>
  );
  return (
    <>
      <svg
        className="puppet-area drawing puppet-cutout-trace"
        aria-label="Trace cutout"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const p = point(e);
          if (pivot) {
            if (Math.hypot(p[0] - pin.x, p[1] - pin.y) > 0.0001)
              finish({ points, pivot: p, angle: pin.cutout?.angle ?? 9 });
          } else if (points.length < 48) setPoints([...points, p]);
        }}
        onPointerMove={(e) => setHover(point(e))}
        onPointerLeave={() => setHover(null)}
      >
        <polygon points={points.map((p) => p.join(',')).join(' ')} />
        {!pivot && points.length > 0 && hover && (
          <line x1={points.at(-1)![0]} y1={points.at(-1)![1]} x2={hover[0]} y2={hover[1]} />
        )}
        {pivot && hover && <line x1={pin.x} y1={pin.y} x2={hover[0]} y2={hover[1]} />}
      </svg>
      {host ? createPortal(hint, host) : hint}
    </>
  );
}
