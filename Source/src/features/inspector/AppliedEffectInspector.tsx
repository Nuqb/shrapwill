import { EffectMotionFields } from './EffectMotionFields';
import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Clip, Edit } from '../../types';
import { neutralVideoEffects, legacyEffectStyles } from '../library/videoEffects';
import { missingContentNotice } from '../preview/ported/availability';
import { portedShader } from '../preview/ported/registry';
import { InspectorSection, PropertySlider, type PropertyForm } from './InspectorFields';
import { KeyframeButtons, keyframedForm, type KeyframeCursor } from './keyframes';
import { InspectorSlider } from './InspectorSlider';
import { EffectMaskFields } from './EffectMaskFields';
import { EffectKnobFields } from './EffectKnobFields';
import { LetterboxAnimationFields } from './LetterboxAnimationFields';
import letterbox from '../preview/ported/letterbox.json' with { type: 'json' };

const numeric = {
  Speed: 'effectSpeed',
  Strength: 'effectPower',
  Gradual: 'effectGradual',
} as const;
const scalarLabels = {
  mosaic: 'Mosaic',
  rgbSplit: 'RGB separation',
  shake: 'Shake',
  wave: 'Wave distortion',
  vignette: 'Vignette',
  scanlines: 'Scan lines',
  mirror: 'Mirror split',
  effectAmount: 'Style strength',
} as const;

export function AppliedEffectInspector({
  clip,
  form,
  cursor,
  edit,
}: {
  clip: Clip;
  form: PropertyForm;
  cursor?: KeyframeCursor;
  edit: (op: Edit) => Promise<unknown>;
}) {
  const [area, setArea] = useState('Basic');
  const p = form.value;
  const recipe = portedShader(p.originalEffect);
  const isLetterbox = recipe?.kind === letterbox.kind;
  const style = legacyEffectStyles.find((s) => s.effectStyle === p.effectStyle);
  const scalarKeys = (Object.keys(scalarLabels) as (keyof typeof scalarLabels)[]).filter(
    (k) => p[k] || clip.props[k],
  );
  const title =
    recipe?.name ||
    style?.name ||
    (p.originalEffect ? 'Unavailable effect' : scalarKeys.map((k) => scalarLabels[k]).join(' + '));
  const controls = ['Speed', 'Strength', 'RGB_Separate', 'Motion_Blur', 'Gradual'].filter((name) =>
    recipe?.controls?.includes(name),
  );
  const initial = { ...p };
  for (const name of controls) {
    const property = numeric[name as keyof typeof numeric];
    if (property) initial[property] ??= Number(recipe?.defaults?.[name] ?? 0);
  }
  const settings = { ...form, value: initial };
  const keyed = cursor ? keyframedForm(settings, cursor) : settings;
  const enabled = !p.effectDisabled;
  const remove = () => {
    if (!clip.mediaId && !clip.title) {
      void edit({ type: 'delete', ids: [clip.id], ripple: false });
      return;
    }
    form.onCommit({
      ...p,
      ...neutralVideoEffects,
      effectRange: undefined,
      effectMask: undefined,
      effectDisabled: false,
      effectLoop: undefined,
      effectDirection: undefined,
      transparentEffectEdges: false,
      effectKnobs: undefined,
      letterboxCurves: undefined,
      effectSpeed: undefined,
      effectPower: undefined,
      effectGradual: undefined,
      effectRgb: false,
      effectBlur: false,
      keyframes: {
        ...p.keyframes,
        effectSpeed: undefined,
        effectPower: undefined,
        effectGradual: undefined,
        effectStrength: undefined,
      },
    });
  };
  return (
    <InspectorSection
      title={title}
      actions={
        <button
          type="button"
          className="remove-applied-effect"
          aria-label="Remove effect"
          title="Remove effect"
          disabled={form.disabled}
          onClick={(e) => {
            e.preventDefault();
            remove();
          }}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      }
      toggle={
        <button
          className="inspector-section-switch"
          role="switch"
          aria-label={'Enable ' + title}
          aria-checked={enabled}
          disabled={form.disabled}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            form.onCommit({ ...p, effectDisabled: enabled });
          }}
        >
          <span />
        </button>
      }
    >
      {recipe && (
        <div className="effect-settings-tabs" role="tablist" aria-label="Effect settings">
          {['Basic', 'Mask'].map((name) => (
            <button
              key={name}
              role="tab"
              aria-selected={area === name}
              onClick={() => setArea(name)}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <fieldset
        className="inspector-section-fields applied-effect-fields"
        disabled={form.disabled || !enabled}
      >
        {area === 'Mask' && recipe ? (
          <EffectMaskFields form={form} />
        ) : (
          <>
            {p.originalEffect && !recipe && <p className="field-note">{missingContentNotice}</p>}
            {controls.map((name) => {
              const property = numeric[name as keyof typeof numeric];
              if (property)
                return (
                  <div key={name} className="keyframed-row">
                    <InspectorSlider
                      label={name}
                      value={keyed.value[property] ?? 0}
                      min={recipe?.controlLimits?.[name]?.[0] ?? 0}
                      max={recipe?.controlLimits?.[name]?.[1] ?? 100}
                      step={recipe?.controlLimits?.[name]?.[2] ?? 1}
                      disabled={form.disabled}
                      onChange={(n) => keyed.onChange({ ...keyed.value, [property]: n })}
                      onCommit={(n) => keyed.onCommit({ ...keyed.value, [property]: n })}
                      onReset={() =>
                        keyed.onCommit({
                          ...keyed.value,
                          [property]: Number(recipe?.defaults?.[name]),
                        })
                      }
                    />
                    {cursor && (
                      <KeyframeButtons
                        form={keyed}
                        cursor={cursor}
                        property={property}
                        label={name}
                      />
                    )}
                  </div>
                );
              const key = name === 'RGB_Separate' ? 'effectRgb' : 'effectBlur';
              return (
                <label className="transform-toggle" key={name}>
                  {name === 'RGB_Separate' ? 'RGB Separate' : 'Motion Blur'}
                  <input
                    type="checkbox"
                    role="switch"
                    checked={!!p[key]}
                    onChange={(e) => form.onCommit({ ...p, [key]: e.target.checked })}
                  />
                </label>
              );
            })}
            {recipe?.knobs && (
              <EffectKnobFields
                knobs={recipe.knobs}
                form={form}
                indices={isLetterbox ? [0] : undefined}
              />
            )}
            {!controls.some((name) => name in numeric) ||
            p.effectStrength !== 1 ||
            !!p.keyframes?.effectStrength?.length ? (
              <div className="keyframed-row">
                <PropertySlider
                  form={keyed}
                  name="Effect strength"
                  property="effectStrength"
                  limits={[0, 100, 0.1]}
                  factor={100}
                  unit="%"
                />
                {cursor && (
                  <KeyframeButtons
                    form={keyed}
                    cursor={cursor}
                    property="effectStrength"
                    label="Effect strength"
                  />
                )}
              </div>
            ) : null}
            {scalarKeys.map((k) =>
              k === 'mirror' ? (
                <label key={k} className="transform-toggle">
                  Mirror split
                  <input
                    type="checkbox"
                    role="switch"
                    checked={!!p.mirror}
                    onChange={(e) => form.onCommit({ ...p, mirror: e.target.checked ? 1 : 0 })}
                  />
                </label>
              ) : (
                <PropertySlider
                  key={k}
                  form={form}
                  name={scalarLabels[k]}
                  property={k}
                  limits={[
                    0,
                    k === 'mosaic' ? 25 : ['rgbSplit', 'shake', 'wave'].includes(k) ? 10 : 100,
                    0.1,
                  ]}
                  factor={100}
                  unit="%"
                />
              ),
            )}
            {isLetterbox ? (
              <LetterboxAnimationFields form={form} />
            ) : (
              <EffectMotionFields form={form} element={!!(clip.mediaId || clip.title)} />
            )}
          </>
        )}
      </fieldset>
    </InspectorSection>
  );
}
