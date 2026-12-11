import { compareNames } from '../../displayOrder';
import { useMemo, useSyncExternalStore } from 'react';
import {
  packProgramList,
  subscribePackPrograms,
  type PackProgram,
} from '../preview/ported/registry';
import { neutralVideoEffects, type VideoEffectPreset } from './videoEffects';
import shakeNames from './catalog/shake-effects.json' with { type: 'json' };
import { transitionPresets } from './presets';
import type { PresetCategoryGroup } from './presetOrdering';

export type PackCover = { sha256: string; ext: string };
export type PackTransitionPreset = {
  kind: string;
  name: string;
  category: string;
  cover?: PackCover;
};
export type PackVideoEffectPreset = VideoEffectPreset & { cover?: PackCover; hasArtwork?: boolean };

/** Content-pack recipes; re-renders when the pack is loaded or changed. */
export function usePackPrograms() {
  return useSyncExternalStore(subscribePackPrograms, packProgramList);
}

export function packTransitionPresets(programs: readonly PackProgram[]): PackTransitionPreset[] {
  return programs
    .filter((program) => (program.sceneInputs ?? 2) === 2)
    .map(({ kind, name, category, cover }) => ({ kind, name, category, cover }));
}

/** One display list for built-in and installed transitions. */
export function useTransitionPresets(): PackTransitionPreset[] {
  const programs = usePackPrograms();
  return useMemo(
    () => [...transitionPresets, ...packTransitionPresets(programs)].sort(compareNames),
    [programs],
  );
}

export function packVideoEffects(programs: readonly PackProgram[]): PackVideoEffectPreset[] {
  return programs
    .filter((program) => program.sceneInputs === 1 && program.family === 'effect')
    .map((program) => ({
      ...neutralVideoEffects,
      name: program.name,
      category: program.category,
      description: `${program.category} video effect`,
      originalEffect: program.kind,
      cover: program.cover,
      hasArtwork: program.sourceType === 'video-overlay',
    }));
}

/** One library category per pack category, in first-seen order. */
export function packEffectCategories(effects: readonly PackVideoEffectPreset[]) {
  const groups = new Map<string, string[]>();
  for (const effect of effects) {
    if (effect.category === 'Shake' && shakeNames.includes(effect.name)) continue;
    const category = effect.category === 'Shake' ? 'Other imported effects' : effect.category;
    const names = groups.get(category) ?? [];
    names.push(effect.name);
    groups.set(category, names);
  }
  return [...groups].map(([name, names]): PresetCategoryGroup => ({ name, names }));
}
