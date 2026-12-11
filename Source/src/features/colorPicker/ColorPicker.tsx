import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { rememberColor, rememberGradient } from '../../services/pickerPalette';
import { PickerPanel } from './PickerPanel';
import { useDropdownRef } from '../motion/expandCollapse';
import { paintBackground, type Paint } from './paint';
import './picker.css';

type Props = {
  label: string;
  value: Paint;
  disabled?: boolean;
  rich?: boolean;
  onChange: (p: Paint) => void;
  onCommit?: (p: Paint) => void;
};
type Session = { start: Paint; current: Paint; recent?: string };

function usePlacement(
  panel: RefObject<HTMLDivElement | null>,
  trigger: RefObject<HTMLButtonElement | null>,
  open: boolean,
) {
  useLayoutEffect(() => {
    const popup = panel.current,
      button = trigger.current;
    if (!open || !popup || !button) return;
    popup.showPopover();
    const place = () => {
      const a = button.getBoundingClientRect(),
        w = popup.offsetWidth,
        h = popup.offsetHeight;
      const left =
        a.left >= w + 8
          ? a.left - w - 6
          : a.right + w + 8 <= innerWidth
            ? a.right + 6
            : a.right - w;
      popup.style.left = Math.max(4, Math.min(innerWidth - w - 4, left)) + 'px';
      popup.style.top = Math.max(4, Math.min(innerHeight - h - 4, a.top)) + 'px';
    };
    place();
    popup.focus({ preventScroll: true });
    const observer = new ResizeObserver(place);
    observer.observe(popup);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
    };
  }, [open, panel, trigger]);
}
export function ColorPicker({ label, value, disabled, rich = false, onChange, onCommit }: Props) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    session = useRef<Session | null>(null);
  const panelRef = useDropdownRef(panel);
  const callbacks = useRef({ onChange, onCommit });
  callbacks.current = { onChange, onCommit };
  function close(save: boolean) {
    const edit = session.current;
    session.current = null;
    if (edit && edit.current !== edit.start && !trigger.current?.matches(':disabled')) {
      if (save) {
        callbacks.current.onCommit?.(edit.current);
        if (edit.current.fill?.kind === 'gradient') rememberGradient('recent', edit.current.fill);
        else if (edit.recent && edit.current.fill?.kind !== 'texture')
          rememberColor('recent', edit.recent);
      } else callbacks.current.onChange(edit.start);
    }
    setOpen(false);
  }
  usePlacement(panel, trigger, open);
  useLayoutEffect(() => {
    if (!open) return;
    if (disabled) {
      close(false);
      return;
    }
    const outside = (e: Event) => {
      const path = e.composedPath();
      if (
        panel.current &&
        !path.includes(panel.current) &&
        trigger.current &&
        !path.includes(trigger.current)
      )
        close(true);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open, disabled]);
  const update = (paint: Paint, recent?: string) => {
    const edit = session.current;
    if (!edit || trigger.current?.matches(':disabled')) return;
    edit.current = paint;
    if (recent) edit.recent = recent;
    onChange(paint);
  };
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="cp-trigger"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (open) {
            close(true);
            return;
          }
          session.current = { start: value, current: value };
          setOpen(true);
        }}
      >
        <span style={{ background: paintBackground(value), opacity: value.opacity ?? 1 }} />
      </button>
      {open && (
        <div
          className="cp-popup"
          role="dialog"
          aria-label={label + ' picker'}
          popover="manual"
          ref={panelRef}
          tabIndex={-1}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <PickerPanel paint={session.current?.current ?? value} rich={rich} update={update} />
        </div>
      )}
    </>
  );
}
