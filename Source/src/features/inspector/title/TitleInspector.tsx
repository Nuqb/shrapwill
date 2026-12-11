import type { PropertyForm } from '../InspectorFields';
import { KeyframeButtons, keyframedForm, type KeyframeCursor } from '../keyframes';
import { VideoSection } from '../VideoSection';
import { MotionBlurField } from '../TransformOptions';
import { FootageBlurSection } from '../FootageBlurSection';
import {
  CompositingFields,
  FlipFields,
  PlacementFields,
  ScaleFields,
  resetTransform,
} from '../VideoTransformFields';
import { TemplateSlots } from './TemplateSlots';
import type { TitleForm } from './TitleFields';
import { TitleStylePresets, TitleText } from './TitleText';
import { TitleStyleSections } from './TitleStyleSections';

/** Titles tab: text, typography, style presets and text styling sections. */
export function TitlesTab({
  form,
  name,
  clipId,
  onSlotCommit,
}: {
  form: TitleForm;
  name: string;
  clipId: string;
  onSlotCommit: (slot: string, text: string) => void;
}) {
  if (form.title.template)
    return (
      <TemplateSlots
        title={form.title}
        disabled={form.disabled}
        onChange={form.onChange}
        onSlotCommit={onSlotCommit}
      />
    );
  return (
    <>
      <TitleText form={form} name={name} />
      <TitleStylePresets form={form} clipId={clipId} />
      <TitleStyleSections form={form} />
    </>
  );
}

/** Video tab for titles: scale, position, rotation, blend mode and opacity. */
export function TitleVideoTab({
  picture,
  cursor,
}: {
  picture: PropertyForm;
  cursor?: KeyframeCursor;
}) {
  const form = cursor ? keyframedForm(picture, cursor) : picture;
  return (
    <>
      <VideoSection
        form={form}
        setting="transformEnabled"
        title="Transform"
        onReset={() => resetTransform(picture)}
        actions={
          cursor && (
            <KeyframeButtons
              form={form}
              cursor={cursor}
              property="scale"
              group={['scale', 'scaleY', 'x', 'y', 'rotation']}
              label="Transform"
            />
          )
        }
      >
        <ScaleFields form={form} cursor={cursor} />
        <PlacementFields form={form} cursor={cursor} />
        <MotionBlurField form={form} cursor={cursor} />
        <FlipFields form={form} />
      </VideoSection>
      <VideoSection title="Compositing" setting="compositingEnabled" form={form}>
        <CompositingFields form={form} cursor={cursor} />
      </VideoSection>
      <FootageBlurSection form={picture} footage={false} />
    </>
  );
}
