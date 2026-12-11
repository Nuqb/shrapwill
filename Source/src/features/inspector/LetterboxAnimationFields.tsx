import letterbox from '../preview/ported/letterbox.json' with { type: 'json' };
import { InspectorSection, type PropertyForm } from './InspectorFields';
import { EffectKnobFields } from './EffectKnobFields';
import { EffectMotionFields } from './EffectMotionFields';
import { SlidePresetPicker } from './SlidePresetPicker';

const slides = [
  { phase: 'in', toggle: 1, duration: 2 },
  { phase: 'out', toggle: 3, duration: 4 },
] as const;

export function LetterboxAnimationFields({ form }: { form: PropertyForm }) {
  const enabled = slides.filter(({ toggle }) => (form.value.effectKnobs?.[toggle] ?? 0) >= 0.5);
  return (
    <>
      <EffectKnobFields knobs={letterbox.knobs} form={form} indices={[1, 3]} />
      {enabled.length > 0 && (
        <InspectorSection title="Animation">
          {enabled.map(({ phase, duration }) => (
            <div className="letterbox-slide" key={phase}>
              <EffectKnobFields knobs={letterbox.knobs} form={form} indices={[duration]} />
              <SlidePresetPicker form={form} phase={phase} />
            </div>
          ))}
          <EffectMotionFields form={form} element={false} />
        </InspectorSection>
      )}
    </>
  );
}
