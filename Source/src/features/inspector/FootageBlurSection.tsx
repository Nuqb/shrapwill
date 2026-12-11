import type { PropertyForm } from './InspectorFields';
import { InspectorSlider } from './InspectorSlider';
import { VideoSection, videoDefaults } from './VideoSection';
import type { VideoSettings } from '../../types';

export function FootageBlurSection({ form, footage }: { form: PropertyForm; footage: boolean }) {
  const video = { ...videoDefaults, ...form.value.video };
  const next = (part: Partial<VideoSettings>) => ({ ...form.value, video: { ...video, ...part } });
  return (
    <VideoSection
      title="Motion Blur"
      setting="footageBlurEnabled"
      form={footage ? form : { ...form, disabled: true }}
    >
      {!footage && <p className="field-note">Frame blending requires video footage.</p>}
      {(['blurRange', 'blurIntensity'] as const).map((key, i) => (
        <InspectorSlider
          key={key}
          label={i ? 'Intensity' : 'Range'}
          min={0}
          max={100}
          value={video[key] ?? (i ? 50 : 40)}
          disabled={form.disabled}
          onChange={(n) => form.onChange(next({ [key]: n }))}
          onCommit={(n) => form.onCommit(next({ [key]: n }))}
          onReset={() => form.onCommit(next({ [key]: i ? 50 : 40 }))}
        />
      ))}
      <label className="numeric-field">
        Direction
        <select
          value={video.blurDirection ?? 'centered'}
          onChange={(e) =>
            form.onCommit(next({ blurDirection: e.target.value as VideoSettings['blurDirection'] }))
          }
        >
          <option value="centered">Centered</option>
          <option value="forward">Forward</option>
          <option value="backward">Backward</option>
        </select>
      </label>
    </VideoSection>
  );
}
