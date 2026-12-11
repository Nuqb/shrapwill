import type { PointerEvent } from 'react';
import { NumberField } from '../fields/NumberField';
export function GradientAngle({
  angle,
  change,
}: {
  angle: number;
  change: (angle: number) => void;
}) {
  const point = (e: PointerEvent<HTMLButtonElement>) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - bounds.left - bounds.width / 2,
      y = e.clientY - bounds.top - bounds.height / 2;
    if (Math.hypot(x, y) > 1) change(Math.round((Math.atan2(y, x) * 180) / Math.PI));
  };
  return (
    <div className="cp-angle">
      <span>Angle</span>
      <NumberField
        aria-label="Gradient angle"
        min={-360}
        max={360}
        step={0.1}
        value={angle}
        onValue={change}
      />
      <button
        type="button"
        role="slider"
        aria-label="Gradient angle dial"
        aria-valuemin={-360}
        aria-valuemax={360}
        aria-valuenow={angle}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          point(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e);
        }}
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
          e.preventDefault();
          change(
            Math.max(
              -360,
              Math.min(360, angle + (['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1)),
            ),
          );
        }}
      >
        <i style={{ transform: `rotate(${angle}deg)` }} />
      </button>
    </div>
  );
}
