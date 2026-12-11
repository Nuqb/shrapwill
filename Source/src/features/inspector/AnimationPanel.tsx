import { useState } from 'react';
import { fpsOf, type Properties, type FrameRate } from '../../types';
import { AnimationControls } from './AnimationControls';
import type { PropertyForm } from './InspectorFields';
import { InspectorTabs } from './InspectorTabs';
import { TextAnimationPanel } from './title/TextAnimationPanel';

export function AnimationPanel({
  title,
  duration,
  fps,
  form,
  applyTitle,
  play,
}: {
  title: boolean;
  duration: number;
  fps: FrameRate;
  form: PropertyForm;
  applyTitle: (next: Properties) => Promise<unknown>;
  play?: (frame: number) => void;
}) {
  const areas = ['Motion Presets', 'Keyframe Presets'];
  if (title) areas.unshift('Title Presets');
  const [area, setArea] = useState(areas[0]);
  return (
    <>
      <InspectorTabs label="Animation areas" items={areas} value={area} onChange={setArea} />
      {area === 'Title Presets' ? (
        <TextAnimationPanel
          duration={duration}
          props={form.value}
          fps={fpsOf(fps)}
          locked={form.disabled}
          applyTitle={applyTitle}
          play={play}
        />
      ) : (
        <AnimationControls duration={duration} fps={fps} form={form} tab={area} />
      )}
    </>
  );
}
