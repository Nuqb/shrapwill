import { useEffect, useId, useRef, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { InspectorNumberInput } from './InspectorNumberInput';

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  disabled: boolean;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
  onReset?: () => void;
  endpoints?: [string, string];
  decimals?: number;
  /** Shown after the label, such as the agent-change dot while reviewing. */
  mark?: ReactNode;
};
/** Pitch shows a bare number; its unit is too long for the value box. */
const hiddenUnits = new Set([' semitones']);
export function InspectorSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  disabled,
  onChange,
  onCommit,
  onReset,
  endpoints,
  decimals = 2,
  mark,
}: Props) {
  const shownUnit = hiddenUnits.has(unit) ? '' : unit.trim();
  const id = useId();
  const latest = useRef(value);
  const dirty = useRef(false);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const finish = () => {
    if (!dirty.current) return;
    dirty.current = false;
    onCommit(latest.current);
  };
  return (
    <div className="audio-control-row audio-slider inspector-control-row">
      <label htmlFor={id}>
        {label}
        {mark}
      </label>
      <div className="audio-range-track">
        {endpoints && <span>{endpoints[0]}</span>}
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => {
            dirty.current = true;
            latest.current = +e.target.value;
            onChange(latest.current);
          }}
          onPointerUp={finish}
          onPointerCancel={finish}
          onBlur={finish}
          onKeyUp={(e) => {
            if (
              [
                'ArrowLeft',
                'ArrowRight',
                'ArrowUp',
                'ArrowDown',
                'Home',
                'End',
                'PageUp',
                'PageDown',
              ].includes(e.key)
            )
              finish();
          }}
        />
        {endpoints && <span>{endpoints[1]}</span>}
      </div>
      {/* Every slider value is a box you can type into or drag to scrub. */}
      <div
        className={shownUnit ? 'inspector-measurement' : undefined}
        style={shownUnit ? undefined : { display: 'contents' }}
      >
        <InspectorNumberInput
          className="inspector-slider-value"
          label={`${label} value`}
          min={min}
          max={max}
          step={step}
          value={value}
          decimals={unit === ' semitones' ? 1 : decimals}
          disabled={disabled}
          onChange={onChange}
          onCommit={onCommit}
        />
        {shownUnit && <small aria-hidden="true">{shownUnit}</small>}
      </div>
      {onReset && (
        <button
          className="audio-control-reset"
          title={'Reset ' + label}
          aria-label={'Reset ' + label}
          disabled={disabled}
          onClick={onReset}
        >
          <RotateCcw size={11} />
        </button>
      )}
    </div>
  );
}
