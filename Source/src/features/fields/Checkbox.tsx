import type { ReactNode } from 'react';
import { Check } from 'lucide-react';

export type CheckboxProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  children?: ReactNode;
  className?: string;
  title?: string;
  'aria-label'?: string;
};

/** Themed checkbox shared across dialogs, captions, and inspector panels. */
export function Checkbox({
  checked,
  onChange,
  disabled,
  children,
  className,
  title,
  'aria-label': ariaLabel,
}: CheckboxProps) {
  const classes = ['checkbox', disabled ? 'is-disabled' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  return (
    <label className={classes} title={title}>
      <input
        type="checkbox"
        className="checkbox-input"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="checkbox-box" aria-hidden="true">
        <Check className="checkbox-mark" size={12} strokeWidth={3} />
      </span>
      {children != null && <span className="checkbox-label">{children}</span>}
    </label>
  );
}
