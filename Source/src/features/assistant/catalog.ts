// Searches the libraries the user browses: transitions, filters, effects, titles,
// stickers, templates, bundled media and motion presets.
import { filterPresets, titlePresets, transitionPresets } from '../library/presets';
import { videoEffects } from '../library/videoEffects';
import { packTitles, packTitleStyle } from '../library/packTitles';
import { animationPresets, isTitleMotion } from '../preview/animation';
import { getTitleLibrary, insertable } from '../../services/desktop/captions';
import { loadStickerLibrary } from '../../services/desktop/stickers';
import { loadTemplateLibrary } from '../../services/desktop/templates';
import { loadContentLibrary } from '../../services/desktop/contentLibrary';
import { blendModeNames, blendModes } from '../preview/blend';
import { voiceCharacters, voiceFilters } from '../audio/settings';

export const catalogKinds = [
  'transitions',
  'filters',
  'video_effects',
  'titles',
  'stickers',
  'templates',
  'music',
  'sound_effects',
  'elements',
  'backgrounds',
  'animations',
  'blend_modes',
  'voice_presets',
] as const;
export type CatalogKind = (typeof catalogKinds)[number];

export type CatalogItem = { id: string; name: string; category?: string } & Record<string, unknown>;

const sections = {
  music: 'music',
  sound_effects: 'sound-effects',
  elements: 'elements',
  backgrounds: 'backgrounds',
} as const;

async function items(kind: CatalogKind): Promise<CatalogItem[]> {
  switch (kind) {
    case 'transitions':
      return transitionPresets.map((t) => ({ id: t.kind, name: t.name, category: t.category }));
    case 'filters':
      return filterPresets.map((f) => ({
        id: f.name,
        name: f.name,
        category: f.category,
        ...(f.originalFilter ? { layer: f.originalFilter } : {}),
      }));
    case 'video_effects':
      return videoEffects.map((e) => ({
        id: e.name,
        name: e.name,
        category: e.category,
        description: e.description,
        ...(e.originalEffect ? { layer: e.originalEffect } : {}),
      }));
    case 'titles':
      return titleItems();
    case 'stickers': {
      const library = await loadStickerLibrary();
      return (library?.stickers ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        category: s.categories[0],
        kind: s.kind,
      }));
    }
    case 'templates': {
      const library = await loadTemplateLibrary();
      return (library?.templates ?? []).map((t) => ({
        id: t.id,
        name: t.name,
        category: t.categories[0],
        aspects: t.aspects,
        seconds: t.duration,
        mediaSlots: t.slots,
        textSlots: t.textSlots,
      }));
    }
    case 'animations':
      return animationItems();
    case 'blend_modes':
      return blendModes.map((mode) => ({ id: mode, name: blendModeNames[mode] }));
    case 'voice_presets':
      return [
        ...Object.entries(voiceFilters).map(([id, name]) => ({
          id,
          name,
          category: 'voiceFilter',
        })),
        ...Object.entries(voiceCharacters).map(([id, name]) => ({
          id,
          name,
          category: 'voiceCharacter',
        })),
      ];
    default:
      return contentItems(sections[kind]);
  }
}

async function titleItems(): Promise<CatalogItem[]> {
  const custom = await getTitleLibrary().catch(() => undefined);
  return [
    ...titlePresets.map((t) => ({
      id: t.style,
      name: t.name,
      category: t.category,
      sample: t.sample,
    })),
    ...(custom?.presets ?? []).filter(insertable).map((p) => ({
      id: `custom:${p.id}`,
      name: p.name,
      category: p.kind === 'voice' ? 'Voice profiles' : 'My titles',
    })),
    ...packTitles()
      .filter((t) => t.support.status !== 'unsupported')
      .map((t) => ({
        id: packTitleStyle(t.id),
        name: t.name,
        category: t.category?.path.join(' / '),
        layered: true,
        ...(t.support.status === 'partial' ? { note: t.support.reasons.join(' ') } : {}),
      })),
  ];
}

async function animationItems(): Promise<CatalogItem[]> {
  const { motions } = await loadContentLibrary();
  return [...animationPresets, ...motions]
    .filter((m) => !('unavailable' in m && m.unavailable))
    .map((m) => ({
      id: m.id,
      name: m.name,
      category: 'category' in m ? String(m.category) : undefined,
      scene: m.scene,
      ...(isTitleMotion(m) ? { forTitles: true } : {}),
    }));
}

async function contentItems(section: string): Promise<CatalogItem[]> {
  const { entries } = await loadContentLibrary();
  return entries
    .filter((e) => e.section === section && !e.unavailable)
    .map((e) => ({
      id: e.id,
      name: e.name,
      category: e.category,
      kind: e.kind,
      seconds: Math.round(e.duration * 10) / 10,
    }));
}

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Items whose name, category or description contain every word of the query. */
export async function searchCatalog(kind: CatalogKind, query = '', limit = 40) {
  const all = await items(kind);
  const wanted = words(query);
  const found = all.filter((item) => {
    const text =
      `${item.id} ${item.name} ${item.category ?? ''} ${item.description ?? ''}`.toLowerCase();
    return wanted.every((word) => text.includes(word));
  });
  return { total: found.length, items: found.slice(0, limit) };
}

/** One item by exact id (or, failing that, exact name). */
export async function catalogItem(kind: CatalogKind, id: string) {
  const all = await items(kind);
  const lower = id.toLowerCase();
  return (
    all.find((item) => item.id === id) ?? all.find((item) => item.name.toLowerCase() === lower)
  );
}

export { filterPresets, videoEffects };
