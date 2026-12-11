/** Easing shared by every interface animation. */
export const motionEasing = 'cubic-bezier(0.22, 1, 0.36, 1)';

export const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Copies `node` into an inert, aria-hidden element fixed at the same place on screen, so
 * an exit animation can play after React has removed or hidden the live element.
 */
export function createExitSnapshot(node: HTMLElement) {
  const rect = node.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const snapshot = node.cloneNode(true) as HTMLElement;
  snapshot.inert = true;
  snapshot.setAttribute('aria-hidden', 'true');
  // A closed popover is never drawn, and the copy is not in the top layer anyway.
  snapshot.removeAttribute('popover');
  snapshot.dataset.overlayExit = '';
  for (const element of [snapshot, ...snapshot.querySelectorAll('[id]')]) {
    element.removeAttribute('id');
  }
  Object.assign(snapshot.style, {
    position: 'fixed',
    inset: 'auto',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: '0',
    transform: 'none',
    translate: 'none',
    scale: 'none',
    pointerEvents: 'none',
  });
  document.body.append(snapshot);
  const originals = node.querySelectorAll<HTMLElement>('*');
  snapshot.querySelectorAll<HTMLElement>('*').forEach((element, index) => {
    element.scrollTop = originals[index].scrollTop;
    element.scrollLeft = originals[index].scrollLeft;
  });
  return snapshot;
}
