import { useRef, useState } from 'react';
import { useNumberScrub } from './useNumberScrub';

type Props = {
  label: string;
  className?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  decimals?: number;
  disabled: boolean;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
};

export function InspectorNumberInput({
  label,
  className,
  value,
  min,
  max,
  step,
  decimals,
  disabled,
  onChange,
  onCommit,
}: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<string | null>(null);
  const precision = decimals ?? Math.max(0, -Math.floor(Math.log10(step)));
  const format = (n: number) => n.toFixed(precision);
  const bounded = (n: number) => +format(Math.max(min, Math.min(max, n)));
  const updateDraft = (text: string | null) => {
    pending.current = text;
    setDraft(text);
  };
  const finishText = (acceptEmpty: boolean) => {
    const text = pending.current;
    if (text === null) return;
    updateDraft(null);
    const trimmed = text.trim();
    if (!trimmed && !acceptEmpty) return;
    const next = Number(trimmed);
    if (Number.isFinite(next)) onCommit(bounded(next));
  };
  const scrub = useNumberScrub({
    min,
    max,
    value,
    bounded,
    onStart: () => updateDraft(null),
    onChange,
    onCommit,
  });
  return (
    <input
      type="text"
      inputMode={precision ? 'decimal' : 'numeric'}
      role="spinbutton"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      className={['inspector-scrub-number', className].filter(Boolean).join(' ')}
      value={draft ?? format(value)}
      disabled={disabled}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => updateDraft(event.target.value)}
      onBlur={() => finishText(false)}
      onDragStart={(event) => event.preventDefault()}
      {...scrub}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Escape') updateDraft(null);
          else finishText(true);
          event.currentTarget.blur();
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const typed = pending.current?.trim();
          const base = typed && Number.isFinite(Number(typed)) ? Number(typed) : value;
          updateDraft(null);
          onCommit(bounded(base + (event.key === 'ArrowUp' ? step : -step)));
        }
      }}
    />
  );
}
