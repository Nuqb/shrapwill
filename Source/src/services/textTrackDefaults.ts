export const titleUpdateModes = {
  ask: 'Ask each time',
  existing: 'Apply to existing titles',
  future: 'Use for new titles only',
} as const;

export type TitleUpdateMode = keyof typeof titleUpdateModes;
const storageKey = 'shrapwill-text-track-defaults-v1';

export function isTitleUpdateMode(value: string): value is TitleUpdateMode {
  return Object.hasOwn(titleUpdateModes, value);
}

export function readTitleUpdateMode(): TitleUpdateMode {
  try {
    const value = localStorage.getItem(storageKey);
    return value && isTitleUpdateMode(value) ? value : 'ask';
  } catch {
    return 'ask';
  }
}

export function saveTitleUpdateMode(value: TitleUpdateMode) {
  localStorage.setItem(storageKey, value);
}
