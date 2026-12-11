import { createExitSnapshot, motionEasing, prefersReducedMotion } from '../motion/shared';

function animateSurface(node: HTMLElement, closing: boolean) {
  return node.animate(
    closing
      ? [
          { translate: '0 0', scale: '1' },
          { translate: '0 6px', scale: '0.985' },
        ]
      : [
          {
            translate: 'var(--overlay-enter-translate, 0 10px)',
            scale: 'var(--overlay-enter-scale, 0.975)',
          },
          { translate: '0 0', scale: '1' },
        ],
    { duration: closing ? 140 : 220, easing: motionEasing, fill: 'both' },
  );
}

function exitSnapshot(node: HTMLElement, opacity: string) {
  const snapshot = createExitSnapshot(node);
  if (!snapshot) return;
  const surface = snapshot.classList.contains('modal-backdrop')
    ? snapshot.firstElementChild
    : snapshot;
  if (surface instanceof HTMLElement) animateSurface(surface, true);
  const fade = snapshot.animate([{ opacity }, { opacity: 0 }], {
    duration: 140,
    easing: 'ease-out',
    fill: 'both',
  });
  const remove = () => snapshot.remove();
  fade.onfinish = remove;
  fade.oncancel = remove;
}

// React removes live controls immediately, restoring focus and releasing listeners.
// Only an inert, aria-hidden visual snapshot remains for the brief exit animation.
// Menus and panels that drop open from a button use `dropdownMotion` instead.
export function overlayMotion(node: HTMLElement | null) {
  if (!node || prefersReducedMotion()) return;
  const surface = node.classList.contains('modal-backdrop') ? node.firstElementChild : node;
  const movement = surface instanceof HTMLElement ? animateSurface(surface, false) : undefined;
  const fade = node.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 180,
    easing: motionEasing,
    fill: 'both',
  });
  return () => {
    const opacity = getComputedStyle(node).opacity;
    movement?.cancel();
    fade.cancel();
    if (node.isConnected && !prefersReducedMotion()) exitSnapshot(node, opacity);
  };
}
