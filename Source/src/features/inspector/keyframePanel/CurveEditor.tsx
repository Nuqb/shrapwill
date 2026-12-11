import { useRef, useState } from 'react';
import type { CurveHandles } from '../../../types';
import { clampHandles, shapeAt, type Curve } from '../../preview/easing';

/** Plot area inside the 300×210 view box: x 0..1 and y -0.5..1.5 around a 0..1 box. */
const X = (v: number) => 30 + v * 240;
const Y = (v: number) => 160 - v * 100;

function bezierPath([x1, y1, x2, y2]: CurveHandles) {
  return `M${X(0)},${Y(0)} C${X(x1)},${Y(y1)} ${X(x2)},${Y(y2)} ${X(1)},${Y(1)}`;
}

/**
 * The large curve for one segment. Curves with handles can be reshaped by dragging
 * the two round handles; fixed shapes (hold, bounce, spring) are drawn as they are.
 */
export function CurveEditor({
  curve,
  disabled,
  onDraft,
  onCommit,
}: {
  curve: Curve;
  disabled: boolean;
  onDraft: (handles: CurveHandles) => void;
  onCommit: (handles: CurveHandles) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState<CurveHandles | null>(null);
  // Smooth fixed shapes start from close handles; dragging turns them into a drawn curve.
  const editable = curve.handles ?? curve.seed;
  const handles = dragging ?? editable;

  function press(e: React.PointerEvent, handle: 1 | 2) {
    if (disabled || !editable || e.button !== 0) return;
    e.preventDefault();
    const start = editable;
    let next: CurveHandles = start;
    const toCurve = (ev: PointerEvent): CurveHandles => {
      const point = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(
        svg.current!.getScreenCTM()!.inverse(),
      );
      const [x, y] = [(point.x - 30) / 240, (160 - point.y) / 100];
      return clampHandles(handle === 1 ? [x, y, start[2], start[3]] : [start[0], start[1], x, y]);
    };
    const move = (ev: PointerEvent) => {
      next = toCurve(ev);
      setDragging(next);
      onDraft(next);
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      setDragging(null);
      if (next !== start) onCommit(next);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  const path = dragging || curve.handles ? bezierPath(handles!) : sampledPath(curve);
  return (
    <svg
      ref={svg}
      className={`curve-editor ${disabled ? 'disabled' : ''}`}
      viewBox="0 0 300 210"
      role="img"
      aria-label={`${curve.name} curve`}
    >
      <rect className="curve-box" x={30} y={60} width={240} height={100} />
      <line className="curve-baseline" x1={X(0)} y1={Y(0)} x2={X(1)} y2={Y(1)} />
      <path className="curve-line" d={path} />
      {handles && (
        <>
          <line className="curve-arm" x1={X(0)} y1={Y(0)} x2={X(handles[0])} y2={Y(handles[1])} />
          <line className="curve-arm" x1={X(1)} y1={Y(1)} x2={X(handles[2])} y2={Y(handles[3])} />
          {[1, 2].map((handle) => (
            <circle
              key={handle}
              className="curve-handle"
              cx={X(handles[handle === 1 ? 0 : 2])}
              cy={Y(handles[handle === 1 ? 1 : 3])}
              r={7}
              aria-label={`Curve handle ${handle}`}
              onPointerDown={(e) => press(e, handle as 1 | 2)}
            />
          ))}
        </>
      )}
    </svg>
  );
}

/** A fixed shape sampled into the same plot area as the handles. */
function sampledPath(curve: Curve) {
  const points: string[] = [];
  for (let n = 0; n <= 80; n++) {
    const u = n / 80;
    points.push(`${X(u).toFixed(1)},${Y(shapeAt(curve, u)).toFixed(1)}`);
  }
  return `M${points.join('L')}`;
}
