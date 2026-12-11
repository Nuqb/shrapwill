import type { ReactNode } from 'react';
import { videoDefaults } from '../../types';
import { InspectorSection, SectionSwitch, type PropertyForm } from './InspectorFields';
export { videoDefaults } from '../../types';
export function VideoSection({
  title,
  setting,
  form,
  children,
  onReset,
  open,
  actions,
}: {
  title: string;
  setting: 'transformEnabled' | 'compositingEnabled' | 'footageBlurEnabled';
  form: PropertyForm;
  children: ReactNode;
  onReset?: () => void;
  open?: boolean;
  actions?: ReactNode;
}) {
  const video = { ...videoDefaults, ...form.value.video };
  return (
    <InspectorSection
      title={title}
      disabled={form.disabled}
      open={open}
      onReset={onReset}
      actions={actions}
      toggle={
        <SectionSwitch
          title={title}
          enabled={!!video[setting]}
          disabled={form.disabled}
          onToggle={(enabled) =>
            form.onCommit({ ...form.value, video: { ...video, [setting]: enabled } })
          }
        />
      }
    >
      <fieldset
        className={`inspector-section-fields${setting === 'transformEnabled' ? ' transform-fields' : ''}`}
        disabled={form.disabled || !video[setting]}
      >
        {children}
      </fieldset>
    </InspectorSection>
  );
}
