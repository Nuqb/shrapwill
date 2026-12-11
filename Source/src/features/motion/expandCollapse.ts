import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createExitSnapshot, motionEasing, prefersReducedMotion } from './shared';

/**
 * The one expand and collapse animation in Shrapwill. Everything that opens or folds
 * away uses one of these entry points so it moves with the same timing:
 *
 * - `useCollapse` for an inline region React shows and hides (it pushes content below).
 * - `detailsMotion` as the ref of a `<details>` element.
 * - `dropdownMotion` (or `useDropdownRef`) for a menu or panel that drops open from a
 *   button. Give it `data-expand="up"` when it opens above the button.
 *
 * Content stays still while its box grows or shrinks around it, and reduced-motion
 * preferences skip the animation.
 */
export const expandTiming = { expand: 220, collapse: 170, easing: motionEasing } as const;

type InlineStyle = { overflow: string; boxSizing: string; inert: boolean };
type Running = { animation: Animation; style: InlineStyle };

/** Height animations in progress, so a reversal starts from the size on screen. */
const running = new WeakMap<HTMLElement, Running>();

/** Whether a height animation is still moving, so a reversal starts from its size. */
const moving = (element: HTMLElement) => running.get(element)?.animation.playState === 'running';

/** Cancels a running animation and returns the inline styles to restore when done. */
function stop(element: HTMLElement): InlineStyle {
  const current = running.get(element);
  current?.animation.cancel();
  running.delete(element);
  return (
    current?.style ?? {
      overflow: element.style.overflow,
      boxSizing: element.style.boxSizing,
      inert: element.inert,
    }
  );
}

function play(
  element: HTMLElement,
  frames: Keyframe[],
  motion: { expanding: boolean; style: InlineStyle; done?: () => void },
) {
  const { expanding, style, done } = motion;
  // `clip` hides the overflow without changing margins or scrolling like `hidden` would.
  element.style.overflow = 'clip';
  element.style.boxSizing = 'border-box';
  const animation = element.animate(frames, {
    duration: expanding ? expandTiming.expand : expandTiming.collapse,
    easing: expandTiming.easing,
  });
  running.set(element, { animation, style });
  animation.onfinish = () => {
    if (running.get(element)?.animation !== animation) return;
    running.delete(element);
    element.style.overflow = style.overflow;
    element.style.boxSizing = style.boxSizing;
    element.inert = style.inert;
    done?.();
  };
}

// Inline regions -------------------------------------------------------------------

const edges = [
  'paddingTop',
  'paddingBottom',
  'marginTop',
  'marginBottom',
  'borderTopWidth',
  'borderBottomWidth',
] as const;

const foldedRegion: Keyframe = {
  height: '0px',
  opacity: 0,
  ...Object.fromEntries(edges.map((edge) => [edge, '0px'])),
};

function regionFrame(element: HTMLElement): Keyframe {
  const style = getComputedStyle(element);
  const frame: Keyframe = { height: `${element.offsetHeight}px`, opacity: style.opacity };
  for (const edge of edges) frame[edge] = style[edge];
  return frame;
}

function expandRegion(element: HTMLElement) {
  const from = moving(element) ? regionFrame(element) : foldedRegion;
  const style = stop(element);
  element.inert = style.inert;
  play(element, [from, regionFrame(element)], { expanding: true, style });
}

function collapseRegion(element: HTMLElement, done: () => void) {
  const from = regionFrame(element);
  const style = stop(element);
  // The folding content can no longer be focused or clicked.
  element.inert = true;
  play(element, [from, foldedRegion], { expanding: false, style, done });
}

/**
 * Animates a region that React shows only while `open`. Render the region while `shown`
 * is true and attach `ref` to it; it stays rendered until it has finished collapsing.
 */
export function useCollapse<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  const [shown, setShown] = useState(open);
  const last = useRef(open);
  if (open && !shown) setShown(true);
  useLayoutEffect(() => {
    if (last.current === open) return;
    last.current = open;
    const element = ref.current;
    if (!element || prefersReducedMotion()) {
      if (!open) setShown(false);
      return;
    }
    if (open) expandRegion(element);
    else collapseRegion(element, () => setShown(false));
  }, [open]);
  return { ref, shown };
}

// Details elements -----------------------------------------------------------------

/** Animates a `<details>` between its summary row and its full height. */
function animateDetails(details: HTMLDetailsElement, opening: boolean, watch: MutationObserver) {
  const setOpen = (open: boolean) => {
    details.open = open;
    watch.takeRecords();
  };
  const onScreen = moving(details) ? `${details.offsetHeight}px` : undefined;
  const style = stop(details);
  setOpen(false);
  const closed = `${details.offsetHeight}px`;
  // Stay open while collapsing so the content is visible until the box has shrunk.
  setOpen(true);
  const full = `${details.offsetHeight}px`;
  const from = onScreen ?? (opening ? closed : full);
  details.toggleAttribute('data-collapsing', !opening);
  play(details, [{ height: from }, { height: opening ? full : closed }], {
    expanding: opening,
    style,
    done: () => {
      details.removeAttribute('data-collapsing');
      if (!opening) setOpen(false);
    },
  });
}

/**
 * Ref for a `<details>` element. Animates opening and closing, whether from its summary
 * or from React changing `open`. Style `[open]` states with `:not([data-collapsing])`
 * where they should change as soon as the section starts to close.
 */
export function detailsMotion(details: HTMLDetailsElement | null) {
  if (!details) return;
  let open = details.open;
  const watch = new MutationObserver(() => {
    // While collapsing, the element is still open, so clicking its summary closes it
    // again; treat any change then as a request to reopen.
    const wanted = details.hasAttribute('data-collapsing') || details.open;
    if (wanted === open) return;
    open = wanted;
    if (prefersReducedMotion()) {
      const style = stop(details);
      details.style.overflow = style.overflow;
      details.style.boxSizing = style.boxSizing;
      details.removeAttribute('data-collapsing');
      details.open = wanted;
      watch.takeRecords();
      return;
    }
    animateDetails(details, wanted, watch);
  });
  watch.observe(details, { attributes: true, attributeFilter: ['open'] });
  return () => watch.disconnect();
}

// Dropdown menus and panels --------------------------------------------------------

/** Room around the panel so its shadow is not clipped while it opens. */
const shadowRoom = '-64px';

function revealFrames(node: HTMLElement): Keyframe[] {
  const up = node.dataset.expand === 'up';
  const room = shadowRoom;
  const folded = up ? `inset(100% ${room} ${room} ${room})` : `inset(${room} ${room} 100% ${room})`;
  return [
    { clipPath: folded, opacity: 0 },
    { opacity: 1, offset: 0.35 },
    { clipPath: `inset(${room})`, opacity: 1 },
  ];
}

const reveals = new WeakMap<HTMLElement, Animation>();

function reveal(node: HTMLElement) {
  if (prefersReducedMotion()) return;
  reveals.get(node)?.cancel();
  reveals.set(
    node,
    node.animate(revealFrames(node), {
      duration: expandTiming.expand,
      easing: expandTiming.easing,
    }),
  );
}

/** Folds a copy of the panel back into its button after the live panel is gone. */
function conceal(node: HTMLElement) {
  reveals.get(node)?.cancel();
  reveals.delete(node);
  if (!node.isConnected || prefersReducedMotion()) return;
  const snapshot = createExitSnapshot(node);
  if (!snapshot) return;
  snapshot.style.zIndex = '10000';
  const fold = snapshot.animate([...revealFrames(node)].reverse(), {
    duration: expandTiming.collapse,
    easing: expandTiming.easing,
    fill: 'both',
  });
  const remove = () => snapshot.remove();
  fold.onfinish = remove;
  fold.oncancel = remove;
}

/**
 * Ref for a menu or panel that drops open from a button. Elements React mounts and
 * unmounts animate on both; elements with a `popover` attribute animate as they are
 * shown and hidden. Live controls go away at once, so focus and listeners are released
 * immediately and only an inert copy plays the collapse.
 */
export function dropdownMotion(node: HTMLElement | null) {
  if (!node) return;
  if (!node.hasAttribute('popover')) {
    reveal(node);
    return () => conceal(node);
  }
  const toggle = (event: Event) => {
    if ((event as ToggleEvent).newState === 'open') reveal(node);
    else conceal(node);
  };
  node.addEventListener('beforetoggle', toggle);
  return () => {
    node.removeEventListener('beforetoggle', toggle);
    if (node.matches(':popover-open')) conceal(node);
  };
}

/** A stable ref that fills `target` and applies `dropdownMotion`. */
export function useDropdownRef<T extends HTMLElement>(target: RefObject<T | null>) {
  return useCallback(
    (node: T | null) => {
      target.current = node;
      const cleanup = dropdownMotion(node);
      return () => {
        cleanup?.();
        target.current = null;
      };
    },
    [target],
  );
}
