// Shared keyframe interface state: which segment the timeline and the Keyframes
// panel are looking at, plus the saved keyframe preferences. Both panels read it
// through `useKeyframeStore`, so selecting a bar in one shows it in the other.
import { useSyncExternalStore } from 'react';
import type { CurveHandles, KeyedProperty, KeyframeEase, Keyframes } from '../../types';
import {
  readKeyframePreferences,
  saveKeyframePreferences,
  type KeyframePreferences,
  type KeyframeView,
  type KeyframeVisibility,
} from '../../services/keyframePreferences';
import { sameHandles } from '../preview/easing';

/** The segment (bar) in focus: `index` is its first key. */
export interface KeyframeFocus {
  clipId: string;
  property: KeyedProperty;
  index: number;
  /** A single key was picked (graph point) rather than the change after it. */
  key?: boolean;
}

interface KeyframeState extends KeyframePreferences {
  focus: KeyframeFocus | null;
  /** Bumped when a segment is opened, so the inspector shows the Keyframes tab. */
  openRequest: number;
  /** A change whose reverse is being placed on the timeline. */
  placing: KeyframeFocus | null;
  /** Keys being dragged in the timeline rows, drawn until the edit lands. */
  dragDraft: { clipId: string; keys: Keyframes } | null;
}

let state: KeyframeState = {
  ...readKeyframePreferences(),
  focus: null,
  openRequest: 0,
  placing: null,
  dragDraft: null,
};
const listeners = new Set<() => void>();

function update(change: Partial<KeyframeState>, persist = false) {
  state = { ...state, ...change };
  if (persist) {
    const { view, autoStart, savedCurves, visibility, rowsAlways, defaultCurve, linked } = state;
    saveKeyframePreferences({
      view,
      autoStart,
      savedCurves,
      visibility,
      rowsAlways,
      defaultCurve,
      linked,
    });
  }
  listeners.forEach((listener) => listener());
}

export const keyframeStore = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Focuses a segment; `open` also brings the Keyframes tab forward. */
  focus(focus: KeyframeFocus | null, open = false) {
    const same = JSON.stringify(focus) === JSON.stringify(state.focus);
    if (same && !open) return;
    update({ focus, ...(open ? { openRequest: state.openRequest + 1 } : {}) });
  },
  setView: (view: KeyframeView) => update({ view }, true),
  setAutoStart: (autoStart: boolean) => update({ autoStart }, true),
  setRowsAlways: (rowsAlways: boolean) => update({ rowsAlways }, true),
  setVisibility: (visibility: KeyframeVisibility) => update({ visibility }, true),
  setDefaultCurve: (defaultCurve: KeyframeEase) => update({ defaultCurve }, true),
  setLinked: (linked: boolean) => update({ linked }, true),
  /** Starts choosing where the reverse of a change goes; null stops. */
  placeReverse: (placing: KeyframeFocus | null) => update({ placing }),
  setDragDraft: (dragDraft: KeyframeState['dragDraft']) => update({ dragDraft }),
  saveCurve(handles: CurveHandles) {
    if (state.savedCurves.some((saved) => sameHandles(saved, handles))) return;
    update({ savedCurves: [...state.savedCurves, handles] }, true);
  },
  forgetCurve: (index: number) =>
    update({ savedCurves: state.savedCurves.filter((_, n) => n !== index) }, true),
};

export function useKeyframeStore() {
  return useSyncExternalStore(keyframeStore.subscribe, keyframeStore.get);
}
