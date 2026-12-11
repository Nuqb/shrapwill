import { useRef, type CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  icon?: LucideIcon;
};

type Props<T extends string> = {
  label: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
};

/** One choice from a few, with a highlight that slides to the chosen option. */
export function SegmentedSwitch<T extends string>({ label, value, options, onChange }: Props<T>) {
  const group = useRef<HTMLDivElement>(null);
  const active = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const choose = (index: number) => {
    onChange(options[index].value);
    group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[index]?.focus();
  };
  const style = { '--segments': options.length, '--active': active } as CSSProperties;
  return (
    <div ref={group} className="segmented" role="radiogroup" aria-label={label} style={style}>
      <span className="segmented-pill" aria-hidden="true" />
      {options.map((option, index) => {
        const Icon = option.icon;
        const selected = index === active;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
              if (!step) return;
              event.preventDefault();
              choose((index + step + options.length) % options.length);
            }}
          >
            {Icon && <Icon size={15} aria-hidden="true" />}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
