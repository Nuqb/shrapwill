import { useState } from 'react';
import {
  FlipHorizontal2,
  FlipVertical2,
  LockKeyhole,
  LockKeyholeOpen,
  RotateCw,
  RotateCcw,
} from 'lucide-react';
import { PropertyNumber, PropertySlider, type PropertyForm } from './InspectorFields';
import { InspectorSlider } from './InspectorSlider';
import { blendModeNames, blendModes } from '../preview/blend';
import { videoDefaults } from './VideoSection';
import { KeyframeButtons, KeyframeEase, type KeyframeCursor } from './keyframes';
import type { KeyedProperty } from '../../types';
import { propertyValue } from '../preview/keyframes';

type Fields = {
  /** A form already showing values at the playhead when keyframes are edited. */
  form: PropertyForm;
  cursor?: KeyframeCursor;
};

function Keyed({
  form,
  cursor,
  property,
  label,
}: Fields & { property: KeyedProperty; label: string }) {
  return cursor ? (
    <KeyframeButtons form={form} property={property} label={label} cursor={cursor} />
  ) : null;
}

/** Resets the transform while preserving compositing and volume keys. */
export function resetTransform(form: PropertyForm) {
  const video = { ...videoDefaults, ...form.value.video };
  const { opacity, gainDb, effectStrength, effectSpeed, effectPower, effectGradual } =
    form.value.keyframes ?? {};
  form.onCommit({
    ...form.value,
    video: {
      ...video,
      heightScale: 1,
      flipHorizontal: false,
      flipVertical: false,
      pathCurve: false,
      motionBlurEnabled: false,
      motionBlur: undefined,
      shutterSamples: undefined,
      shutterPhase: undefined,
    },
    x: 0,
    y: 0,
    scale: 1,
    scaleY: undefined,
    anchorX: 0,
    anchorY: 0,
    cornerRadius: 0,
    rotation: 0,
    keyframes: [opacity, gainDb, effectStrength, effectSpeed, effectPower, effectGradual].some(
      (k) => k?.length,
    )
      ? { opacity, gainDb, effectStrength, effectSpeed, effectPower, effectGradual }
      : undefined,
  });
}

/** Width and height can be animated independently. */
export function ScaleFields({ form, cursor }: Fields) {
  const [linked, setLinked] = useState(true);
  const value = form.value;
  const scaleY = propertyValue(value, 'scaleY');
  const explicitHeight = value.scaleY !== undefined || !!value.keyframes?.scaleY?.length;
  const bounded = (scale: number) => Math.max(0.01, Math.min(10, scale));
  const slider = (axis: 'Width' | 'Height', property: 'scale' | 'scaleY', scale: number) => {
    const resize = (n: number) => {
      const factor = n / 100;
      if (property === 'scale') {
        if (linked && !explicitHeight) return { ...value, scale: factor };
        const heightKeys =
          !linked &&
          !explicitHeight &&
          value.keyframes?.scale?.map((key) => ({
            ...key,
            value: key.value * (value.video?.heightScale ?? 1),
          }));
        return {
          ...value,
          scale: factor,
          scaleY: linked ? bounded((scaleY * factor) / value.scale) : scaleY,
          ...(heightKeys ? { keyframes: { ...value.keyframes, scaleY: heightKeys } } : {}),
        };
      }
      if (!linked) return { ...value, scaleY: factor };
      return {
        ...value,
        scale: bounded((value.scale * factor) / scaleY),
        ...(explicitHeight ? { scaleY: factor } : {}),
      };
    };
    return (
      <div className="keyframed-row transform-slider">
        <InspectorSlider
          label={axis}
          value={scale * 100}
          min={1}
          max={300}
          step={0.01}
          unit=" %"
          disabled={form.disabled}
          onChange={(n) => form.onChange(resize(n))}
          onCommit={(n) => form.onCommit(resize(n))}
          onReset={() => form.onCommit(resize(100))}
        />
        <Keyed form={form} cursor={cursor} property={property} label={axis} />
      </div>
    );
  };
  return (
    <div className="transform-scale">
      <div className="transform-scale-heading">Scale</div>
      <div className="transform-scale-rows">
        {slider('Width', 'scale', value.scale)}
        {slider('Height', 'scaleY', scaleY)}
        <button
          type="button"
          className="transform-scale-lock"
          aria-label="Link width and height"
          aria-pressed={linked}
          title="Link width and height"
          disabled={form.disabled}
          onClick={() => setLinked(!linked)}
        >
          {linked ? <LockKeyhole size={12} /> : <LockKeyholeOpen size={12} />}
        </button>
      </div>
    </div>
  );
}

export function CoordinateFields({ form, cursor, anchor = false }: Fields & { anchor?: boolean }) {
  const [x, y] = anchor ? (['anchorX', 'anchorY'] as const) : (['x', 'y'] as const);
  const label = anchor ? 'Anchor Point' : 'Position';
  return (
    <div className="transform-coordinates">
      <span>{label}</span>
      <PropertyNumber
        form={form}
        prefix="X"
        label={label + ' X'}
        property={x}
        min={-4000}
        max={4000}
        step={0.01}
      />
      <PropertyNumber
        form={form}
        prefix="Y"
        label={label + ' Y'}
        property={y}
        min={-4000}
        max={4000}
        step={0.01}
      />
      {cursor && (
        <KeyframeButtons form={form} cursor={cursor} property={x} group={[x, y]} label={label} />
      )}
    </div>
  );
}

export function RotationField({ form, cursor }: Fields) {
  const set = (n: number) => ({ ...form.value, rotation: n });
  return (
    <div className="keyframed-row transform-slider">
      <InspectorSlider
        label="Rotation"
        value={form.value.rotation}
        min={-180}
        max={180}
        step={0.01}
        unit="°"
        disabled={form.disabled}
        onChange={(n) => form.onChange(set(n))}
        onCommit={(n) => form.onCommit(set(n))}
        onReset={() => form.onCommit(set(0))}
      />
      <Keyed form={form} cursor={cursor} property="rotation" label="Rotation" />
    </div>
  );
}

export function PlacementFields(fields: Fields) {
  return (
    <>
      <CoordinateFields {...fields} />
      <RotationField {...fields} />
      {fields.cursor && (
        <KeyframeEase
          form={fields.form}
          cursor={fields.cursor}
          properties={['x', 'y', 'scale', 'scaleY', 'rotation']}
        />
      )}
    </>
  );
}

/** Blend mode and keyframeable opacity. */
export function CompositingFields({ form, cursor }: Fields) {
  return (
    <>
      <label className="inspector-labeled-field">
        <span>Blend Mode</span>
        <select
          aria-label="Blend Mode"
          disabled={form.disabled}
          value={form.value.blendMode || 'normal'}
          onChange={(e) =>
            form.onCommit({
              ...form.value,
              blendMode: e.target.value === 'normal' ? '' : e.target.value,
            })
          }
        >
          {blendModes.map((mode) => (
            <option key={mode} value={mode}>
              {blendModeNames[mode]}
            </option>
          ))}
        </select>
      </label>
      <div className="keyframed-row">
        <PropertySlider
          form={form}
          name="Opacity"
          property="opacity"
          limits={[0, 100, 1]}
          factor={100}
          unit=" %"
        />
        <Keyed form={form} cursor={cursor} property="opacity" label="Opacity" />
      </div>
      {cursor && <KeyframeEase form={form} cursor={cursor} properties={['opacity']} />}
    </>
  );
}

/** Shared flip and quarter-turn controls. */
export function FlipFields({ form }: Fields) {
  const video = { ...videoDefaults, ...form.value.video };
  return (
    <div className="inspector-flip-row">
      <span>Flip</span>
      <button
        type="button"
        disabled={form.disabled}
        title="Flip horizontal"
        aria-label="Flip horizontal"
        aria-pressed={video.flipHorizontal}
        onClick={() =>
          form.onCommit({
            ...form.value,
            video: { ...video, flipHorizontal: !video.flipHorizontal },
          })
        }
      >
        <FlipHorizontal2 size={15} />
      </button>
      <button
        type="button"
        disabled={form.disabled}
        title="Flip vertical"
        aria-label="Flip vertical"
        aria-pressed={video.flipVertical}
        onClick={() =>
          form.onCommit({
            ...form.value,
            video: { ...video, flipVertical: !video.flipVertical },
          })
        }
      >
        <FlipVertical2 size={15} />
      </button>
      <button
        type="button"
        disabled={form.disabled}
        title="Rotate clockwise"
        aria-label="Rotate clockwise"
        onClick={() =>
          form.onCommit({
            ...form.value,
            rotation: ((((form.value.rotation + 90 + 180) % 360) + 360) % 360) - 180,
          })
        }
      >
        <RotateCw size={15} />
      </button>
      <button
        type="button"
        disabled={form.disabled}
        title="Rotate counterclockwise"
        aria-label="Rotate counterclockwise"
        onClick={() =>
          form.onCommit({
            ...form.value,
            rotation: ((((form.value.rotation - 90 + 180) % 360) + 360) % 360) - 180,
          })
        }
      >
        <RotateCcw size={15} />
      </button>
    </div>
  );
}
