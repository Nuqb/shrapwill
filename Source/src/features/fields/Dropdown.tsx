import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { useDismiss } from './useDismiss';
import { useDropdownRef } from '../motion/expandCollapse';

export type DropdownOption<T extends string> = {
  value: T;
  label: string;
  /** A second, quieter line under the label. */
  detail?: string;
  /** Shown at the right edge, for example a size or status. */
  meta?: ReactNode;
  /** Options with the same group are listed under that heading. */
  group?: string;
  disabled?: boolean;
};

type Props<T extends string> = {
  label: string;
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
};

type Placement = { left: number; width: number; top?: number; bottom?: number; maxHeight: number };

/** A themed select box. The list opens over the page and works with the keyboard. */
export function Dropdown<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: Props<T>) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listRef = useDropdownRef(list);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState<Placement>();
  const selected = options.find((option) => option.value === value);

  const close = (focus = true) => {
    setOpen(false);
    if (focus) trigger.current?.focus();
  };
  const choose = (option: DropdownOption<T> | undefined) => {
    if (!option || option.disabled) return;
    close();
    if (option.value !== value) onChange(option.value);
  };
  const show = () => {
    setActive(Math.max(0, options.indexOf(selected!)));
    setPlacement(place(trigger.current!));
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    list.current?.focus();
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  useDismiss(open, [trigger, list], () => close(false));

  return (
    <div className="dropdown" data-dropdown>
      <button
        ref={trigger}
        type="button"
        className="dropdown-trigger"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => {
          if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault();
            show();
          }
        }}
      >
        <span className="dropdown-value">{selected?.label ?? 'Choose…'}</span>
        {selected?.meta && <span className="dropdown-meta">{selected.meta}</span>}
        <ChevronDown size={15} className="dropdown-chevron expand-chevron" />
      </button>
      {open &&
        placement &&
        createPortal(
          <div
            ref={listRef}
            id={id}
            role="listbox"
            aria-label={label}
            tabIndex={-1}
            className="dropdown-list"
            style={placement}
            data-expand={placement.bottom === undefined ? 'down' : 'up'}
            aria-activedescendant={`${id}-${active}`}
            onKeyDown={(event) => {
              const next = keyboard(event.key, active, options);
              if (next === 'close') close();
              else if (next === 'choose') choose(options[active]);
              else if (next !== null) setActive(next);
              else return;
              event.preventDefault();
              event.stopPropagation();
            }}
          >
            {options.map((option, index) => (
              <OptionRow
                key={option.value}
                id={`${id}-${index}`}
                option={option}
                heading={option.group !== options[index - 1]?.group ? option.group : undefined}
                selected={option.value === value}
                active={index === active}
                onHover={() => setActive(index)}
                onChoose={() => choose(option)}
              />
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

function OptionRow<T extends string>(props: {
  id: string;
  option: DropdownOption<T>;
  heading: string | undefined;
  selected: boolean;
  active: boolean;
  onHover: () => void;
  onChoose: () => void;
}) {
  const { option } = props;
  return (
    <>
      {props.heading && (
        <div className="dropdown-group" role="presentation">
          {props.heading}
        </div>
      )}
      <div
        id={props.id}
        role="option"
        aria-selected={props.selected}
        aria-disabled={option.disabled || undefined}
        className="dropdown-option"
        data-active={props.active || undefined}
        onPointerMove={props.onHover}
        onClick={props.onChoose}
        ref={(node) => {
          if (props.active) node?.scrollIntoView({ block: 'nearest' });
        }}
      >
        <span className="dropdown-check">{props.selected && <Check size={14} />}</span>
        <span className="dropdown-text">
          <span>{option.label}</span>
          {option.detail && <small>{option.detail}</small>}
        </span>
        {option.meta && <span className="dropdown-meta">{option.meta}</span>}
      </div>
    </>
  );
}

/** Opens below the button, or above it when there is more room there. */
function place(button: HTMLElement): Placement {
  const box = button.getBoundingClientRect();
  const below = window.innerHeight - box.bottom - 12;
  const above = box.top - 12;
  const left = box.left;
  const width = box.width;
  if (below >= 220 || below >= above) {
    return { left, width, top: box.bottom + 4, maxHeight: Math.min(320, below) };
  }
  return { left, width, bottom: window.innerHeight - box.top + 4, maxHeight: Math.min(320, above) };
}

/** Maps a key to the next active option, or to closing or choosing. */
function keyboard<T extends string>(
  key: string,
  active: number,
  options: DropdownOption<T>[],
): number | 'close' | 'choose' | null {
  const last = options.length - 1;
  if (key === 'Escape' || key === 'Tab') return 'close';
  if (key === 'Enter' || key === ' ') return 'choose';
  if (key === 'ArrowDown') return Math.min(last, active + 1);
  if (key === 'ArrowUp') return Math.max(0, active - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return last;
  if (key.length !== 1) return null;
  // Type a letter to jump to the next option starting with it.
  const letter = key.toLowerCase();
  const order = [...options.slice(active + 1), ...options.slice(0, active + 1)];
  const match = order.find((option) => option.label.toLowerCase().startsWith(letter));
  return match ? options.indexOf(match) : null;
}
