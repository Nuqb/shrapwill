import { useEffect, useRef, useState } from 'react';
import { shapeAt, type Curve } from '../../preview/easing';

/** A number that commits on Enter or when focus leaves, like the other inspector fields. */
function SegmentNumber({
  label,
  value,
  unit,
  digits,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  unit: string;
  digits: number;
  disabled: boolean;
  onCommit: (value: number) => void;
}) {
  const shown = (Math.round(value * 10 ** digits) / 10 ** digits).toString();
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    const parsed = Number.parseFloat(text);
    if (Number.isFinite(parsed) && parsed.toString() !== shown) onCommit(parsed);
    else setText(shown);
  };
  return (
    <label className="segment-field">
      <span>{label}</span>
      <input
        inputMode="decimal"
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setText(shown);
        }}
      />
      {unit && <em>{unit.trim()}</em>}
    </label>
  );
}

export interface SegmentValues {
  from: number;
  to: number;
  start: number;
  length: number;
}

/** From / To in the property's display unit; Start / Length in seconds. */
export function SegmentFields({
  values,
  factor,
  unit,
  disabled,
  onCommit,
}: {
  values: SegmentValues;
  factor: number;
  unit: string;
  disabled: boolean;
  onCommit: (change: Partial<SegmentValues>) => void;
}) {
  const shared = { disabled, digits: 2 };
  return (
    <div className="segment-fields">
      <SegmentNumber
        {...shared}
        label="From"
        unit={unit}
        value={values.from * factor}
        onCommit={(v) => onCommit({ from: v / factor })}
      />
      <SegmentNumber
        {...shared}
        label="To"
        unit={unit}
        value={values.to * factor}
        onCommit={(v) => onCommit({ to: v / factor })}
      />
      <SegmentNumber
        {...shared}
        label="Start"
        unit="s"
        value={values.start}
        onCommit={(v) => onCommit({ start: Math.max(0, v) })}
      />
      <SegmentNumber
        {...shared}
        label="Length"
        unit="s"
        value={values.length}
        onCommit={(v) => onCommit({ length: Math.max(0, v) })}
      />
    </div>
  );
}

/** A dot that keeps replaying the motion, so the timing can be felt and not only read. */
export function MotionPreview({ curve, color }: { curve: Curve; color: string }) {
  const dot = useRef<HTMLSpanElement>(null);
  const shape = useRef(curve);
  shape.current = curve;
  useEffect(() => {
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      // 1.2 s of motion, then a short rest at each end.
      const cycle = ((now - started) / 1000) % 1.8;
      const u = Math.max(0, Math.min(1, (cycle - 0.3) / 1.2));
      const p = shapeAt(shape.current, u);
      if (dot.current) dot.current.style.left = `${6 + Math.max(-0.1, Math.min(1.1, p)) * 88}%`;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="motion-preview" aria-hidden="true">
      <span ref={dot} style={{ background: color }} />
    </div>
  );
}
