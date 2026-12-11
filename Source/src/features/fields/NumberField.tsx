import { useState, type InputHTMLAttributes } from 'react';
import { parseNumberText } from './numberText';

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max'
> & {
  value: number;
  min?: number;
  max?: number;
  /** Called with each complete number typed (clamped to min/max). */
  onValue: (value: number) => void;
};

/**
 * A number box that can be cleared and retyped. What you type is kept as text
 * while the box has focus, so Backspace can empty it; only complete numbers
 * reach `onValue`. Leaving the box blank (or unfinished) shows the last valid
 * value again. Enter leaves the box, which is when callers commit.
 */
export function NumberField({ value, min, max, onValue, onBlur, onKeyDown, ...input }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...input}
      type="number"
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(event) => {
        const text = event.target.value;
        setDraft(text);
        const next = parseNumberText(text, { min, max });
        if (next !== null) onValue(next);
      }}
      onBlur={(event) => {
        setDraft(null);
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        onKeyDown?.(event);
      }}
    />
  );
}
