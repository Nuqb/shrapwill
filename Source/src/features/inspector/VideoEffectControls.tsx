import { EffectMotionFields } from './EffectMotionFields';
import { legacyEffectStyles } from '../library/videoEffects';
import { ChevronDown } from 'lucide-react';
import { portedShader } from '../preview/ported/registry';
import { missingContentNotice, missingEffectRecipe } from '../preview/ported/availability';
import { useVideoEffectControls, type EffectControlProps } from './useVideoEffectControls';
import { compareNames } from '../../displayOrder';
import { NumberField } from '../fields/NumberField';

import { PropertySlider, type PropertyForm } from './InspectorFields';
import { KeyframeButtons, keyframedForm, type KeyframeCursor } from './keyframes';

const fields = [
  { key: 'effectAmount', label: 'Style strength', max: 100 },
  { key: 'mosaic', label: 'Mosaic block size', max: 25 },
  { key: 'rgbSplit', label: 'RGB separation', max: 10 },
  { key: 'shake', label: 'Shake amount', max: 10 },
  { key: 'wave', label: 'Wave distortion', max: 10 },
  { key: 'vignette', label: 'Vignette', max: 100 },
  { key: 'scanlines', label: 'Scan lines', max: 100 },
] as const;
function EffectAmountField({
  field,
  controls,
  disabled,
}: {
  field: (typeof fields)[number];
  controls: ReturnType<typeof useVideoEffectControls>;
  disabled: boolean;
}) {
  const { key, label, max } = field;
  const { value, change, commit } = controls;
  return (
    <label className="numeric-field" key={key}>
      <span>{label} (%)</span>
      <NumberField
        aria-label={label}
        min={0}
        max={max}
        step={0.1}
        value={Number(((value[key] || 0) * 100).toFixed(2))}
        disabled={disabled}
        onValue={(percent) => change(key, percent / 100)}
        onBlur={() => void commit()}
      />
    </label>
  );
}
function EffectStyleField({
  controls,
  disabled,
}: {
  controls: ReturnType<typeof useVideoEffectControls>;
  disabled: boolean;
}) {
  const { value, change, commit } = controls;
  return (
    <label className="numeric-field">
      <span>{value.originalEffect ? 'Additional effect style' : 'Effect style'}</span>
      <select
        aria-label="Effect style"
        value={value.effectStyle || 0}
        disabled={disabled}
        onChange={(event) => {
          const style = +event.target.value;
          const next = { ...value, effectStyle: style, effectAmount: style ? 0.7 : 0 };
          change('effectStyle', style);
          void commit(next);
        }}
      >
        <option value={0}>Off</option>
        {[...legacyEffectStyles].sort(compareNames).map((effect) => (
          <option key={effect.effectStyle} value={effect.effectStyle}>
            {effect.name}
          </option>
        ))}
      </select>
    </label>
  );
}
export function VideoEffectControls(
  props: EffectControlProps & { form: PropertyForm; cursor?: KeyframeCursor },
) {
  const strength = props.cursor ? keyframedForm(props.form, props.cursor) : props.form;
  const controls = useVideoEffectControls(props);
  const { value, change, commit, reset } = controls;
  return (
    <div className="property-section">
      <h4>
        <ChevronDown size={13} /> Video effects
      </h4>
      {value.originalEffect &&
        (missingEffectRecipe(value.originalEffect) ? (
          <p className="field-note">{missingContentNotice}</p>
        ) : (
          <p className="field-note">Original effect: {portedShader(value.originalEffect)?.name}</p>
        ))}
      <EffectMotionFields
        form={{ ...props.form, value, onCommit: commit }}
        element={!!(props.clip.mediaId || props.clip.title)}
      />
      <EffectStyleField controls={controls} disabled={props.disabled} />
      <PropertySlider
        form={strength}
        name="Effect strength"
        property="effectStrength"
        limits={[0, 100, 0.1]}
        factor={100}
        unit="%"
      />
      {props.cursor && (
        <KeyframeButtons
          form={strength}
          property="effectStrength"
          label="Effect strength"
          cursor={props.cursor}
        />
      )}
      {fields
        .filter((field) => field.key !== 'effectAmount' || value.effectStyle > 0)
        .map((field) => (
          <EffectAmountField
            key={field.key}
            field={field}
            controls={controls}
            disabled={props.disabled}
          />
        ))}
      <label className="numeric-field">
        <span>Mirror split</span>
        <select
          aria-label="Mirror split"
          value={value.mirror || 0}
          disabled={props.disabled}
          onChange={(e) => {
            change('mirror', +e.target.value);
            void commit({ ...value, mirror: +e.target.value });
          }}
        >
          <option value={0}>Off</option>
          <option value={1}>On</option>
        </select>
      </label>
      <button className="secondary full" disabled={props.disabled} onClick={reset}>
        {props.clip.mediaId || props.clip.title ? 'Remove video effects' : 'Reset video effects'}
      </button>
      <p className="field-note">
        Effects combine with your color filter. Resetting one keeps the other.
      </p>
    </div>
  );
}
