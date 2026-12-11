import { useEffect, useRef, useState } from 'react';

export type SettingsCategory =
  | 'home'
  | 'shortcuts'
  | 'appearance'
  | 'timeline'
  | 'captions'
  | 'agent'
  | 'updates';
/** Settings pages other parts of the editor can open directly. */
export type SettingsSection = 'home' | 'updates' | 'captions' | 'agent';

export function useSettingsNavigation(onClose: () => void, initial: SettingsSection = 'home') {
  const trigger = useRef(document.activeElement);
  const [category, setCategory] = useState<SettingsCategory>(initial);
  useEffect(
    () => () => {
      if (trigger.current instanceof HTMLElement && trigger.current.isConnected)
        trigger.current.focus();
    },
    [],
  );
  useEffect(() => {
    if (category === 'shortcuts') return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // An open dropdown list closes itself first.
      if (event.target instanceof Element && event.target.closest('[role="listbox"]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (category !== 'home') setCategory('home');
      else onClose();
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [category, onClose]);
  return { category, setCategory };
}
