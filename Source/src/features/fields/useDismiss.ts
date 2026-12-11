import { useEffect, useRef, type RefObject } from 'react';

/**
 * Calls `dismiss` on a pointer press outside every `inside` element, or when the page
 * scrolls or resizes, while `open` is true.
 */
export function useDismiss(
  open: boolean,
  inside: RefObject<HTMLElement | null>[],
  dismiss: () => void,
  dismissOnLayoutChange = true,
) {
  const latest = useRef(dismiss);
  latest.current = dismiss;
  useEffect(() => {
    if (!open) return;
    const within = (target: EventTarget | null) =>
      inside.some((ref) => ref.current?.contains(target as Node));
    const outside = (event: Event) => {
      if (!within(event.target)) latest.current();
    };
    document.addEventListener('pointerdown', outside, true);
    if (dismissOnLayoutChange) {
      window.addEventListener('scroll', outside, true);
      window.addEventListener('resize', outside);
    }
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', outside);
    };
    // The refs are stable; only opening and closing change the listeners.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, dismissOnLayoutChange]);
}
