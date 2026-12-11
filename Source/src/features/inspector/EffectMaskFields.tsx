import type { EffectMask } from '../../types';
import type { PropertyForm } from './InspectorFields';
import { InspectorSlider } from './InspectorSlider';

const initial: EffectMask = {
  shape: 'ellipse',
  x: 0.5,
  y: 0.5,
  width: 0.5,
  height: 0.5,
  invert: false,
};
export function EffectMaskFields({ form }: { form: PropertyForm }) {
  const mask = form.value.effectMask;
  const next = (effectMask?: EffectMask) => ({ ...form.value, effectMask });
  return (
    <fieldset disabled={form.disabled} className="inspector-section-fields">
      <label className="numeric-field">
        Mask shape
        <select
          value={mask?.shape ?? ''}
          onChange={(e) =>
            form.onCommit(
              next(
                e.target.value
                  ? { ...(mask ?? initial), shape: e.target.value as EffectMask['shape'] }
                  : undefined,
              ),
            )
          }
        >
          <option value="">None</option>
          <option value="ellipse">Ellipse</option>
          <option value="rectangle">Rectangle</option>
        </select>
      </label>
      {mask && (
        <>
          {(['x', 'y', 'width', 'height'] as const).map((key, i) => (
            <InspectorSlider
              key={key}
              label={['Center X', 'Center Y', 'Width', 'Height'][i]}
              value={mask[key] * 100}
              min={i < 2 ? 0 : 1}
              max={100}
              unit=" %"
              disabled={form.disabled}
              onChange={(n) => form.onChange(next({ ...mask, [key]: n / 100 }))}
              onCommit={(n) => form.onCommit(next({ ...mask, [key]: n / 100 }))}
            />
          ))}
          <label className="transform-toggle">
            Invert mask
            <input
              type="checkbox"
              role="switch"
              checked={mask.invert}
              onChange={(e) => form.onCommit(next({ ...mask, invert: e.target.checked }))}
            />
          </label>
        </>
      )}
    </fieldset>
  );
}
