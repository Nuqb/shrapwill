import { useEffect, useState } from 'react';
import { type Modifier } from './shortcutKeyboardLayout';

const none: ReadonlySet<Modifier> = new Set();

function heldFrom(event: KeyboardEvent): ReadonlySet<Modifier> {
  const held = new Set<Modifier>();
  if (event.ctrlKey) held.add('Ctrl');
  if (event.altKey) held.add('Alt');
  if (event.shiftKey) held.add('Shift');
  return held;
}

/** Tracks which of Ctrl, Alt and Shift are physically held, while `enabled`. */
export function useHeldModifiers(enabled: boolean) {
  const [held, setHeld] = useState(none);
  useEffect(() => {
    if (!enabled) {
      setHeld(none);
      return;
    }
    const update = (event: KeyboardEvent) => {
      const next = heldFrom(event);
      setHeld((current) =>
        current.size === next.size && [...next].every((m) => current.has(m)) ? current : next,
      );
    };
    const clear = () => setHeld(none);
    window.addEventListener('keydown', update);
    window.addEventListener('keyup', update);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', update);
      window.removeEventListener('keyup', update);
      window.removeEventListener('blur', clear);
    };
  }, [enabled]);
  return held;
}
