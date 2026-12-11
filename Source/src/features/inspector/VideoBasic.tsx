import type { PropertyForm } from './InspectorFields';
import { useState } from 'react';
import { FootageBlurSection } from './FootageBlurSection';
import { VideoSection } from './VideoSection';
import { MaskControls } from './MaskControls';
import { KeyframeButtons, keyframedForm, type KeyframeCursor } from './keyframes';
import {
  CornerRadiusField,
  MotionBlurField,
  PathCurveField,
  transformKeys,
} from './TransformOptions';
import {
  CompositingFields,
  FlipFields,
  CoordinateFields,
  RotationField,
  ScaleFields,
  resetTransform,
} from './VideoTransformFields';
export function VideoBasic({
  footage = false,
  form: rawForm,
  cursor,
}: {
  footage?: boolean;
  form: PropertyForm;
  cursor?: KeyframeCursor;
}) {
  // With a playhead, keyed properties show and edit their values at the playhead.
  const form = cursor ? keyframedForm(rawForm, cursor) : rawForm;
  const [area, setArea] = useState<'Basic' | 'Mask'>('Basic');
  const areas = (
    <div className="inspector-subtabs" role="tablist" aria-label="Video settings">
      {(['Basic', 'Mask'] as const).map((name) => (
        <button
          key={name}
          type="button"
          role="tab"
          aria-selected={area === name}
          className={area === name ? 'selected' : ''}
          onClick={() => setArea(name)}
        >
          {name}
        </button>
      ))}
    </div>
  );
  if (area === 'Mask')
    return (
      <>
        {areas}
        <MaskControls form={rawForm} />
      </>
    );
  return (
    <>
      {areas}
      <VideoSection
        form={form}
        setting="transformEnabled"
        title="Transform"
        onReset={() => resetTransform(rawForm)}
        actions={
          cursor && (
            <KeyframeButtons
              form={form}
              cursor={cursor}
              property="scale"
              group={[...transformKeys]}
              label="Transform"
            />
          )
        }
      >
        <ScaleFields form={form} cursor={cursor} />
        <CoordinateFields form={form} cursor={cursor} />
        <PathCurveField form={form} />
        <CoordinateFields form={form} cursor={cursor} anchor />
        <RotationField form={form} cursor={cursor} />
        <MotionBlurField form={form} cursor={cursor} />
        <FlipFields form={form} />
        <CornerRadiusField form={form} cursor={cursor} />
      </VideoSection>
      <VideoSection title="Compositing" setting="compositingEnabled" form={form}>
        <CompositingFields form={form} cursor={cursor} />
      </VideoSection>
      <FootageBlurSection form={rawForm} footage={footage} />
    </>
  );
}
