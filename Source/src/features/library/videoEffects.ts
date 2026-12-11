import extraEffects from './catalog/effects.json' with { type: 'json' };
import letterbox from '../preview/ported/letterbox.json' with { type: 'json' };
import type { Properties } from '../../types';
import originals from '../preview/ported/effects-manifest.json' with { type: 'json' };
import { originalPresetCategory } from './presetCategories.ts';
import effectOrder from './catalog/effect-order.json' with { type: 'json' };
import shakeNames from './catalog/shake-effects.json' with { type: 'json' };

export type VideoEffectSettings = Pick<
  Properties,
  | 'mosaic'
  | 'rgbSplit'
  | 'shake'
  | 'mirror'
  | 'wave'
  | 'vignette'
  | 'scanlines'
  | 'effectStyle'
  | 'effectAmount'
  | 'originalEffect'
  | 'effectStrength'
>;
export const neutralVideoEffects: VideoEffectSettings = {
  mosaic: 0,
  rgbSplit: 0,
  shake: 0,
  mirror: 0,
  wave: 0,
  vignette: 0,
  scanlines: 0,
  effectStyle: 0,
  effectAmount: 0,
  originalEffect: '',
  effectStrength: 1,
};
export function hasVideoEffect(p: Properties) {
  return !!(
    p.originalEffect ||
    p.effectStyle ||
    p.shake ||
    p.wave ||
    p.mosaic ||
    p.rgbSplit ||
    p.mirror ||
    p.scanlines ||
    p.vignette
  );
}

function effect(
  name: string,
  category: string,
  description: string,
  settings: Partial<VideoEffectSettings>,
) {
  return { name, category, description, ...neutralVideoEffects, ...settings };
}
const bundledEffects = extraEffects.map(({ name, category, description, ...settings }) =>
  effect(name, category, description, settings),
);
export const legacyEffectStyles = bundledEffects.filter((effect) => effect.effectStyle > 0);
const builtInEffects = [
  effect('None', 'Essentials', 'Remove video effects; keep your color filter', {}),
  effect(letterbox.name, 'Shrapwill', 'Add top and bottom bars that can slide in and out', {
    originalEffect: letterbox.kind,
  }),
  ...bundledEffects.filter((effect) => effect.effectStyle > 0),
  effect('Mosaic', 'Stylize', 'Break the picture into square pixel blocks', { mosaic: 0.035 }),
  effect('RGB split', 'Glitch', 'Separate the red and blue channels sideways', { rgbSplit: 0.012 }),
  effect('Camera shake', 'Motion', 'Fast handheld movement with a safe zoom', { shake: 0.005 }),
  effect('Glitch shake', 'Glitch', 'Combine camera movement and RGB separation', {
    shake: 0.012,
    rgbSplit: 0.018,
  }),
  effect('Mirror split', 'Distortion', 'Reflect the picture around its center', { mirror: 1 }),
  ...bundledEffects.filter((effect) => effect.effectStyle === 0),
];
const originalEffects = originals
  // The source library lists Shock Wave and Shockwave as distinct effects with different shaders.
  .filter(
    (e) =>
      e.status === 'shader' &&
      e.family === 'effect' &&
      (!e.aliasOf || e.kind === 'fx_shock_wave_8efc0fdb') &&
      !e.legacy,
  )
  .map((e) =>
    effect(e.name, originalPresetCategory(e), `${originalPresetCategory(e)} video effect`, {
      originalEffect: e.kind,
    }),
  );
const originalNames = new Set(
  originalEffects.map((e) => e.name.toLowerCase().replace(/[^a-z0-9]/g, '')),
);
const localEffects = builtInEffects.filter(
  (e) => !originalNames.has(e.name.toLowerCase().replace(/[^a-z0-9]/g, '')),
);
export const videoEffects = [localEffects[0], ...originalEffects, ...localEffects.slice(1)];
export type VideoEffectPreset = (typeof videoEffects)[number];
export const videoEffectCategories = [
  ...effectOrder.categories.map((group) =>
    group.name === 'Shake' ? { ...group, names: shakeNames } : group,
  ),
  { name: 'Other imported effects', names: effectOrder.unmatched },
  {
    name: 'Shrapwill',
    names: localEffects.map((entry) => entry.name),
  },
];

// Several editorial groups can include the same effect. In All, use its home category.
const homeCategories = new Map<string, string>();
for (const group of videoEffectCategories) {
  for (const name of group.names) {
    if (
      !homeCategories.has(name) ||
      group.name === 'Shake' ||
      homeCategories.get(name) === 'Annual Highlights'
    )
      homeCategories.set(name, group.name);
  }
}
export function effectReferenceCategory(
  effect: Pick<VideoEffectPreset, 'name' | 'category'>,
  category = 'All',
) {
  return category === 'All' ? (homeCategories.get(effect.name) ?? effect.category) : category;
}
