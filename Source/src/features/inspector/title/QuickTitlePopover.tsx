import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Title } from '../../../types';
import { TITLE_TEXT_LIMIT } from './titleFormat';

const GAP = 10;
const EDGE = 12;

/** Places the popup beside the click, flipping left or up when the window edge is near. */
function placement(x: number, y: number, size: DOMRect) {
  const right = x + GAP + size.width <= window.innerWidth - EDGE;
  const below = y + size.height <= window.innerHeight - EDGE;
  const left = right ? x + GAP : x - GAP - size.width;
  const top = below ? y : y - size.height;
  return {
    left: Math.max(EDGE, Math.min(left, window.innerWidth - EDGE - size.width)),
    top: Math.max(EDGE, Math.min(top, window.innerHeight - EDGE - size.height)),
    origin: `${right ? 'left' : 'right'} ${below ? 'top' : 'bottom'}`,
  };
}

function editedWords(title: Title, fields: FormData): Title {
  if (!title.template) return { ...title, text: String(fields.get('text')) };
  const slots = (title.template.slots ?? []).map((slot) => ({
    ...slot,
    text: String(fields.get(slot.id) ?? slot.text),
  }));
  return { ...title, text: slots[0]?.text ?? title.text, template: { ...title.template, slots } };
}

/** Enter keeps the words (Shift+Enter adds a line); Escape is handled by the popup. */
export function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}

/**
 * A small text popup beside the double-clicked title clip. Clicking elsewhere keeps the change,
 * Escape discards it.
 */
export function QuickTitlePopover({
  title,
  x,
  y,
  save,
  close,
}: {
  title: Title;
  x: number;
  y: number;
  save: (next: Title) => Promise<boolean>;
  close: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState<ReturnType<typeof placement>>();
  useLayoutEffect(() => {
    const node = form.current!;
    setPlace(placement(x, y, node.getBoundingClientRect()));
    node.querySelector('textarea')?.select();
  }, [x, y]);
  async function apply() {
    if (busy || !form.current) return;
    setBusy(true);
    if (await save(editedWords(title, new FormData(form.current)))) close();
    else setBusy(false);
  }
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!form.current?.contains(event.target as Node)) void apply();
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy) close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  });
  const fields = title.template?.slots ?? [{ id: 'text', label: '', text: title.text }];
  return createPortal(
    <form
      ref={form}
      className="quick-title-popover"
      role="dialog"
      aria-label="Edit title text"
      data-placed={!!place}
      style={place && { left: place.left, top: place.top, transformOrigin: place.origin }}
      onSubmit={(event) => {
        event.preventDefault();
        void apply();
      }}
    >
      {fields.map((field) => (
        <label key={field.id}>
          {fields.length > 1 && <span>{field.label || 'Text'}</span>}
          <textarea
            name={field.id}
            aria-label={field.label || 'Title text'}
            defaultValue={field.text}
            rows={Math.min(4, Math.max(2, field.text.split('\n').length))}
            maxLength={TITLE_TEXT_LIMIT}
            readOnly={busy}
            onKeyDown={submitOnEnter}
          />
        </label>
      ))}
      <footer>
        <button type="button" className="text-button" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button className="primary" disabled={busy}>
          Apply
        </button>
      </footer>
    </form>,
    document.body,
  );
}
