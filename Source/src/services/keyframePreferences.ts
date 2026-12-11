import type { CurveHandles, KeyframeEase } from '../types';

/** How keyframes show on the timeline: diamonds on clips, or rows below the selected clip. */
export type KeyframeView = 'diamonds' | 'bars' | 'value' | 'speed';

export type KeyframeVisibility = 'always' | 'selected';

export interface KeyframePreferences {
  view: KeyframeView;
  /** Editing an unkeyed property away from the clip start adds a start key automatically. */
  autoStart: boolean;
  /** Curves the user drew and saved, newest last. */
  savedCurves: CurveHandles[];
  /** Visibility of markers drawn directly on clips. */
  visibility: KeyframeVisibility;
  rowsAlways: boolean;
  /** Curve given to new keyframes; empty keeps them linear. */
  defaultCurve: KeyframeEase;
  /** Changes of different properties over the same span move and take curves together. */
  linked: boolean;
}

const defaults: KeyframePreferences = {
  view: 'diamonds',
  autoStart: false,
  savedCurves: [],
  visibility: 'always',
  rowsAlways: false,
  defaultCurve: '',
  linked: true,
};

export const keyframePreferencesStorageKey = 'shrapwill-keyframe-preferences-v1';
const views: KeyframeView[] = ['diamonds', 'bars', 'value', 'speed'];
const MAX_SAVED_CURVES = 24;

const isHandles = (value: unknown): value is CurveHandles =>
  Array.isArray(value) &&
  value.length === 4 &&
  value.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
  [value[0], value[2]].every((x) => x >= 0 && x <= 1) &&
  [value[1], value[3]].every((y) => y >= -2 && y <= 3);

/** A preset name (unknown names play as linear); a drawn curve cannot be the default. */
const isPresetName = (value: unknown): value is KeyframeEase =>
  typeof value === 'string' && value !== 'custom' && /^[A-Za-z]{0,24}$/.test(value);

export function readKeyframePreferences(): KeyframePreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(keyframePreferencesStorageKey) ?? '{}');
    return {
      view: views.includes(stored.view) ? stored.view : 'diamonds',
      autoStart: stored.autoStart === true,
      savedCurves: Array.isArray(stored.savedCurves)
        ? stored.savedCurves.filter(isHandles).slice(-MAX_SAVED_CURVES)
        : [],
      visibility: stored.visibility === 'selected' ? 'selected' : 'always',
      rowsAlways: stored.rowsAlways === true,
      defaultCurve: isPresetName(stored.defaultCurve) ? stored.defaultCurve : '',
      linked: stored.linked !== false,
    };
  } catch {
    return { ...defaults };
  }
}

export function saveKeyframePreferences(preferences: KeyframePreferences) {
  const savedCurves = preferences.savedCurves.slice(-MAX_SAVED_CURVES);
  try {
    localStorage.setItem(
      keyframePreferencesStorageKey,
      JSON.stringify({ ...preferences, savedCurves }),
    );
  } catch {
    // Preferences are a convenience; a full or blocked storage keeps them for this session only.
  }
}
