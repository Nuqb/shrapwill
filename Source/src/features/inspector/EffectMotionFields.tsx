import type { PropertyForm } from './InspectorFields';
import { effectCapabilities } from '../preview/ported/effectCapabilities';
import { portedShader } from '../preview/ported/registry';

export function EffectMotionFields({ form, element }: { form: PropertyForm; element: boolean }) {
  const p = form.value;
  const scalar = !p.originalEffect && (p.shake > 0 || p.wave > 0);
  const recipe = portedShader(scalar ? 'shrapwill_spatial_motion' : p.originalEffect);
  if (!recipe) return null;
  const { spatial: motion, offerLoop } = effectCapabilities(recipe);
  return (
    <>
      {motion && element && (
        <label className="transform-toggle">
          Fill edges
          <input
            type="checkbox"
            role="switch"
            checked={!p.transparentEffectEdges}
            disabled={form.disabled}
            onChange={(e) => form.onCommit({ ...p, transparentEffectEdges: !e.target.checked })}
          />
        </label>
      )}
      {(offerLoop || p.effectLoop) && !scalar ? (
        <label className="transform-toggle">
          Loop effect
          <input
            type="checkbox"
            role="switch"
            disabled={form.disabled}
            checked={!!p.effectLoop}
            onChange={(e) => form.onCommit({ ...p, effectLoop: e.target.checked })}
          />
        </label>
      ) : null}
      {motion && (
        <label className="numeric-field">
          Motion direction
          <select
            disabled={form.disabled}
            value={p.effectDirection ?? 'original'}
            onChange={(e) =>
              form.onCommit({ ...p, effectDirection: e.target.value as typeof p.effectDirection })
            }
          >
            <option value="original">Original</option>
            <option value="opposite">Opposite</option>
            <option value="both">Both ways</option>
          </select>
        </label>
      )}
    </>
  );
}
