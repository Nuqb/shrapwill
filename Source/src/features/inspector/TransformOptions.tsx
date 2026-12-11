import { InspectorNumberInput } from './InspectorNumberInput';
import { propertyValue } from '../preview/keyframes';
import { InspectorSlider } from './InspectorSlider';
import { useId, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { PropertyForm } from './InspectorFields';
import { KeyframeButtons, KeyframeEase, type KeyframeCursor } from './keyframes';
import { videoDefaults } from './VideoSection';
import { useCollapse } from '../motion/expandCollapse';

export const transformKeys = [
  'scale',
  'scaleY',
  'x',
  'y',
  'anchorX',
  'anchorY',
  'rotation',
  'cornerRadius',
] as const;

type TransformFields = { form: PropertyForm; cursor?: KeyframeCursor };

export function PathCurveField({ form }: TransformFields) {
  const video = { ...videoDefaults, ...form.value.video };
  return (
    <label className="transform-toggle">
      <span>Path Curve</span>
      <input
        type="checkbox"
        role="switch"
        checked={!!video.pathCurve}
        onChange={(e) =>
          form.onCommit({ ...form.value, video: { ...video, pathCurve: e.target.checked } })
        }
      />
    </label>
  );
}

export function MotionBlurField({ form, cursor }: TransformFields) {
  const [expanded, setExpanded] = useState(true);
  const fields = useCollapse<HTMLDivElement>(expanded);
  const fieldsId = useId();
  const video = { ...videoDefaults, ...form.value.video };
  const next = (patch: Partial<typeof video>) => ({ ...form.value, video: { ...video, ...patch } });
  return (
    <>
      <div className="transform-toggle shutter-heading">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={fieldsId}
          onClick={() => setExpanded(!expanded)}
        >
          Motion Blur <ChevronRight size={12} className="expand-chevron" aria-hidden="true" />
        </button>
        <input
          type="checkbox"
          role="switch"
          aria-label="Motion Blur"
          checked={!!video.motionBlurEnabled}
          onChange={(e) =>
            form.onCommit({
              ...form.value,
              video: {
                ...video,
                shutterSamples: video.shutterSamples ?? 16,
                shutterPhase: video.shutterPhase ?? -90,
                motionBlurEnabled: e.target.checked,
              },
            })
          }
        />
      </div>
      <div
        id={fieldsId}
        ref={fields.ref}
        className="transform-slider shutter-fields"
        hidden={!fields.shown}
      >
        {(
          [
            ['Shutter Angle', 'motionBlur', 0, 360, 360, 180],
            ['Shutter Phase', 'shutterPhase', -360, 360, 1, -90],
            ['Samples', 'shutterSamples', 2, 32, 1, 16],
          ] as const
        ).map(([label, key, min, max, factor, reset]) => {
          const disabled = form.disabled || !video.motionBlurEnabled;
          const value = propertyValue(form.value, key) * factor;
          const control = {
            value,
            min,
            max,
            disabled,
            onChange: (n: number) => form.onChange(next({ [key]: n / factor })),
            onCommit: (n: number) => form.onCommit(next({ [key]: n / factor })),
          };
          return (
            <div className="shutter-row" key={key}>
              {key === 'shutterSamples' ? (
                <InspectorSlider {...control} label={label} decimals={0} />
              ) : (
                <div className="shutter-angle">
                  <span>{label}</span>
                  <label className="shutter-number">
                    <InspectorNumberInput {...control} label={label + ' value'} step={0.01} />
                    <span aria-hidden="true">°</span>
                  </label>
                  <button
                    type="button"
                    className="shutter-dial"
                    disabled={disabled}
                    title={'Reset ' + label}
                    aria-label={'Reset ' + label}
                    onClick={() => control.onCommit(reset)}
                  >
                    <i style={{ transform: 'rotate(' + value + 'deg)' }} />
                  </button>
                </div>
              )}
              {cursor && (
                <KeyframeButtons
                  form={{ ...form, disabled }}
                  cursor={cursor}
                  property={key}
                  label={label}
                />
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

export function CornerRadiusField({ form, cursor }: TransformFields) {
  const radius = (n: number) => ({ ...form.value, cornerRadius: n / 100 });
  return (
    <>
      <div className="keyframed-row transform-slider">
        <InspectorSlider
          label="Corner Radius"
          value={(form.value.cornerRadius ?? 0) * 100}
          min={0}
          max={50}
          step={0.01}
          unit=" %"
          disabled={form.disabled}
          onChange={(n) => form.onChange(radius(n))}
          onCommit={(n) => form.onCommit(radius(n))}
          onReset={() => form.onCommit(radius(0))}
        />
        {cursor && (
          <KeyframeButtons
            form={form}
            cursor={cursor}
            property="cornerRadius"
            label="Corner Radius"
          />
        )}
      </div>
      {cursor && <KeyframeEase form={form} cursor={cursor} properties={[...transformKeys]} />}
    </>
  );
}
