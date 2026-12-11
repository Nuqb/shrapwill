import type { ReactNode } from 'react';
import { ColorPicker } from '../../colorPicker/ColorPicker';
import type { Title } from '../../../types';
import { InspectorSection, SectionSwitch } from '../InspectorFields';
import { InspectorSlider } from '../InspectorSlider';

/** A title being edited: `onChange` shows a draft, `onCommit` records one undoable edit. */
export type TitleForm = {
  title: Title;
  disabled: boolean;
  onChange: (title: Title) => void;
  onCommit: (title: Title) => void;
  /** Places the text on the frame grid and clears any position offset, as one change. */
  align?: (align: TitleAlign, verticalAnchor: TitleGridAnchor) => void;
};

export type TitleAlign = 'left' | 'center' | 'right';
export type TitleGridAnchor = 'top' | 'middle' | 'bottom';

/** Applies a discrete change (button, checkbox, list) as one undoable edit. */
export function applyTitle(form: TitleForm, next: Title) {
  form.onChange(next);
  form.onCommit(next);
}

export function ColorField({
  label,
  value,
  opacity,
  disabled,
  onChange,
  onCommit,
}: {
  label: string;
  value: string;
  opacity?: number;
  disabled: boolean;
  onChange: (color: string, opacity?: number) => void;
  onCommit: (color: string, opacity?: number) => void;
}) {
  return (
    <div className="title-color-field">
      <span>{label}</span>
      <ColorPicker
        label={label}
        value={{ color: value, opacity }}
        disabled={disabled}
        onChange={(p) => onChange(p.color, p.opacity)}
        onCommit={(p) => onCommit(p.color, p.opacity)}
      />
    </div>
  );
}
/** A slider over one numeric title value. */
export function TitleSlider({
  form,
  label,
  value,
  limits,
  unit = '',
  decimals = 0,
  update,
}: {
  form: TitleForm;
  label: string;
  value: number;
  limits: [number, number, number];
  unit?: string;
  decimals?: number;
  update: (value: number) => Title;
}) {
  return (
    <InspectorSlider
      label={label}
      value={value}
      min={limits[0]}
      max={limits[1]}
      step={limits[2]}
      unit={unit}
      decimals={decimals}
      disabled={form.disabled}
      onChange={(n) => form.onChange(update(n))}
      onCommit={(n) => form.onCommit(update(n))}
    />
  );
}

/** A collapsible section with an optional enable switch. */
export function TitleSection({
  title,
  enabled,
  onToggle,
  disabled,
  open = false,
  onReset,
  children,
}: {
  title: string;
  enabled?: boolean;
  onToggle?: (enabled: boolean) => void;
  disabled: boolean;
  open?: boolean;
  onReset?: () => void;
  children: ReactNode;
}) {
  const toggle = onToggle && (
    <SectionSwitch title={title} enabled={!!enabled} disabled={disabled} onToggle={onToggle} />
  );
  return (
    <InspectorSection
      title={title}
      open={open}
      toggle={toggle}
      onReset={onReset}
      disabled={disabled}
    >
      <fieldset
        className="inspector-section-fields"
        disabled={disabled || (onToggle ? !enabled : false)}
      >
        {children}
      </fieldset>
    </InspectorSection>
  );
}
