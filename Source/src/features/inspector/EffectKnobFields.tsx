import type { OriginalProgram } from '../preview/ported/registry';
import type { PropertyForm } from './InspectorFields';
import { InspectorSlider } from './InspectorSlider';
import { ColorField } from './title/TitleFields';

export function EffectKnobFields({
  knobs,
  form,
  indices,
}: {
  knobs: NonNullable<OriginalProgram['knobs']>;
  form: PropertyForm;
  indices?: readonly number[];
}) {
  const p = form.value;
  return knobs.map((knob, i) => {
    if (indices && !indices.includes(i)) return null;
    if (
      knob.enabledBy !== undefined &&
      (p.effectKnobs?.[knob.enabledBy] ?? knobs[knob.enabledBy]?.value ?? 0) < 0.5
    )
      return null;
    const update = (n: number) => {
      const values = [...(p.effectKnobs ?? [])];
      values[i] = Math.max(knob.min, Math.min(knob.max, n));
      return { ...p, effectKnobs: values };
    };
    if (knob.toggle) {
      return (
        <label className="transform-toggle" key={knob.name}>
          {knob.name}
          <input
            type="checkbox"
            role="switch"
            checked={(p.effectKnobs?.[i] ?? knob.value) >= 0.5}
            onChange={(event) => form.onCommit(update(Number(event.target.checked)))}
          />
        </label>
      );
    }
    if (knob.name === 'Color' && knob.min >= 0 && knob.max === 0xffffff) {
      const hex = Math.round(p.effectKnobs?.[i] ?? knob.value)
        .toString(16)
        .padStart(6, '0');
      return (
        <ColorField
          key={knob.name}
          label="Color"
          value={'#' + hex}
          disabled={form.disabled}
          onChange={(color) => form.onChange(update(parseInt(color.slice(1), 16)))}
          onCommit={(color) => form.onCommit(update(parseInt(color.slice(1), 16)))}
        />
      );
    }
    return (
      <InspectorSlider
        key={knob.name}
        label={knob.name === 'Stength' ? 'Strength' : knob.name.replaceAll('_', ' ')}
        value={p.effectKnobs?.[i] ?? knob.value}
        min={knob.min}
        max={knob.max}
        step={knob.step}
        unit={knob.unit}
        disabled={form.disabled}
        onChange={(n) => form.onChange(update(n))}
        onCommit={(n) => form.onCommit(update(n))}
        onReset={() => form.onCommit(update(knob.value))}
      />
    );
  });
}
