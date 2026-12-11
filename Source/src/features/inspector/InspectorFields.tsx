import { RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Properties } from '../../types';
import { defaults } from '../../types';
import { InspectorSlider } from './InspectorSlider';
import { InspectorNumberInput } from './InspectorNumberInput';
import { detailsMotion } from '../motion/expandCollapse';
import { AgentMark, useClipFieldChange } from '../assistant/review/AgentMarks';
export type NumericProperty = Exclude<
  keyof Properties,
  | 'effectKnobs'
  | 'letterboxCurves'
  | 'effectMask'
  | 'effectDisabled'
  | 'effectRgb'
  | 'effectBlur'
  | 'effectLoop'
  | 'effectDirection'
  | 'transparentEffectEdges'
  | 'effectRange'
  | 'audio'
  | 'video'
  | 'puppet'
  | 'animation'
  | 'speed'
  | 'grade'
  | 'originalFilter'
  | 'originalEffect'
  | 'mask'
  | 'blendMode'
  | 'keyframes'
  | 'shapeMask'
  | 'cropPreset'
>;
export type PropertyForm = {
  value: Properties;
  disabled: boolean;
  onChange: (next: Properties) => void;
  onCommit: (next: Properties) => void;
};
export function PropertySlider({
  form,
  name,
  property,
  limits,
  factor = 1,
  offset = 0,
  unit = '',
}: {
  form: PropertyForm;
  name: string;
  property: NumericProperty;
  limits: [number, number, number];
  factor?: number;
  offset?: number;
  unit?: string;
}) {
  const changed = useClipFieldChange(`props.${property}`);
  return (
    <InspectorSlider
      label={name}
      mark={<AgentMark field={changed} />}
      value={((form.value[property] ?? 0) - offset) * factor}
      min={limits[0]}
      max={limits[1]}
      step={limits[2]}
      unit={unit}
      disabled={form.disabled}
      onChange={(n) => form.onChange({ ...form.value, [property]: n / factor + offset })}
      onCommit={(n) => form.onCommit({ ...form.value, [property]: n / factor })}
      onReset={() => form.onCommit({ ...form.value, [property]: defaults[property] })}
    />
  );
}
export function PropertyNumber({
  form,
  label,
  prefix = label === 'Position X' ? 'X' : label === 'Position Y' ? 'Y' : label,
  property,
  min,
  max,
  step = 1,
}: {
  form: PropertyForm;
  label: string;
  prefix?: string;
  property: NumericProperty;
  min: number;
  max: number;
  step?: number;
}) {
  const changed = useClipFieldChange(`props.${property}`);
  return (
    <label className="inspector-number">
      <span>
        {prefix}
        <AgentMark field={changed} />
      </span>
      <InspectorNumberInput
        label={label}
        value={form.value[property] ?? 0}
        min={min}
        max={max}
        step={step}
        disabled={form.disabled}
        onChange={(next) => form.onChange({ ...form.value, [property]: next })}
        onCommit={(next) => form.onCommit({ ...form.value, [property]: next })}
      />
    </label>
  );
}
export function SectionSwitch({
  title,
  enabled,
  disabled,
  onToggle,
}: {
  title: string;
  enabled: boolean;
  disabled: boolean;
  onToggle: (enabled: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="inspector-section-switch"
      role="switch"
      aria-label={'Enable ' + title}
      aria-checked={enabled}
      disabled={disabled}
      onKeyDown={(event) => {
        if (event.key === ' ') event.stopPropagation();
      }}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle(!enabled);
      }}
    >
      <span />
    </button>
  );
}
export function InspectorSection({
  title,
  children,
  open = true,
  onReset,
  disabled,
  toggle,
  actions,
}: {
  title: string;
  toggle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  open?: boolean;
  onReset?: () => void;
  disabled?: boolean;
}) {
  return (
    <details ref={detailsMotion} className="inspector-section" open={open}>
      <summary>
        {toggle}
        <span>{title}</span>
        {actions}
        {onReset && (
          <button
            title={'Reset ' + title}
            aria-label={'Reset ' + title}
            disabled={disabled}
            onClick={(e) => {
              e.preventDefault();
              onReset();
            }}
          >
            <RotateCcw size={12} />
          </button>
        )}
      </summary>
      <div className="inspector-section-content">{children}</div>
    </details>
  );
}
