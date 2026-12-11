import { call, desktop, type Workspace } from './client';
import { contentBlob, contentManifest, loadContentPack, type ContentBlob } from './contentPack';
import type { Snapshot } from '../../types';

/** A content-pack transform motion, sampled exactly as export renders it. */
export interface ContentMotion {
  id: string;
  name: string;
  scene:
    | 'animation_scene_in'
    | 'animation_scene_out'
    | 'animation_scene_loop'
    | 'animation_scene_combo'
    | 'keyframe';
  category: string;
  titles: boolean;
  animator?: string;
  shaderKind?: string;
  unavailable?: string;
  curves: Record<string, [number, number][]>;
}
/** Bundled music, sound effects, elements and backgrounds. */
export interface ContentLibraryEntry {
  id: string;
  name: string;
  section: 'music' | 'sound-effects' | 'elements' | 'backgrounds';
  category: string;
  /** Every library category the item is listed under; the first is `category`. */
  categories: string[];
  kind: 'audio' | 'video' | 'image';
  duration: number;
  file: ContentBlob;
  cover?: ContentBlob;
  hasAlpha: boolean;
  unavailable?: string;
}
export interface ContentLibrary {
  motions: ContentMotion[];
  entries: ContentLibraryEntry[];
}

const sections = {
  audio: { music: 'audio', 'sound-effect': 'audio' },
  media: { element: 'video', background: 'video' },
} as const;
const sectionNames = {
  music: 'music',
  'sound-effect': 'sound-effects',
  element: 'elements',
  background: 'backgrounds',
} as const;
const empty: ContentLibrary = { motions: [], entries: [] };
let library = empty;
let loading: Promise<ContentLibrary> | undefined;
const listeners = new Set<() => void>();

function blob(value: unknown): ContentBlob | undefined {
  const v = value as Partial<ContentBlob> | undefined;
  return typeof v?.sha256 === 'string' && typeof v.ext === 'string'
    ? contentBlob(v.sha256, v.ext)
    : undefined;
}
/** Validates one audio or media manifest entry; malformed entries are skipped. */
export function libraryEntry(
  manifest: 'audio' | 'media',
  value: unknown,
): ContentLibraryEntry | undefined {
  const v = (value ?? {}) as Record<string, unknown>;
  const category = v.category;
  const kinds = sections[manifest] as Record<string, 'audio' | 'video'>;
  const role = typeof v.role === 'string' ? v.role : '';
  const file = blob(v.file);
  if (typeof v.id !== 'string' || typeof v.name !== 'string' || !(role in kinds)) return undefined;
  if (!file && typeof v.unavailable !== 'string') return undefined;
  const image = /^(png|jpe?g|webp|bmp)$/.test(file?.ext ?? '');
  const primary = typeof category === 'string' ? category : '';
  const listed = Array.isArray(v.categories)
    ? v.categories.filter((c): c is string => typeof c === 'string' && c.trim() !== '')
    : [];
  return {
    id: v.id,
    name: v.name,
    section: sectionNames[role as keyof typeof sectionNames],
    category: primary,
    categories: listed.length ? [...new Set(listed)] : primary ? [primary] : [],
    kind: image ? 'image' : kinds[role],
    duration: typeof v.duration === 'number' && v.duration > 0 ? v.duration : 0,
    file: file ?? { sha256: '', ext: '' },
    cover: blob(v.cover),
    hasAlpha: v.hasAlpha === true,
    unavailable: typeof v.unavailable === 'string' ? v.unavailable : undefined,
  };
}
function entries(kind: 'audio' | 'media') {
  const manifest = contentManifest(kind)?.entries ?? [];
  return manifest.flatMap((value) => libraryEntry(kind, value) ?? []);
}
async function read(): Promise<ContentLibrary> {
  if (!desktop) return empty;
  const status = await loadContentPack();
  if (!status?.available) return empty;
  const motions = await call<ContentMotion[]>('content_motions').catch(() => []);
  return { motions, entries: [...entries('audio'), ...entries('media')] };
}

/** Loads bundled motions and library items once and notifies subscribers. */
export function loadContentLibrary() {
  loading ??= read().then((next) => {
    library = next;
    listeners.forEach((listener) => listener());
    return next;
  });
  return loading;
}
/** Forgets the loaded library, for example after the pack location changes. */
export function reloadContentLibrary() {
  loading = undefined;
  return loadContentLibrary();
}
export function contentLibrary(): ContentLibrary {
  return library;
}
export function subscribeContentLibrary(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export interface AddedContentMedia {
  assetId: string;
  snapshot: Snapshot;
}
/** Adds a library file to project media; the project references it by path. */
export function addContentMedia(
  entry: ContentLibraryEntry,
  quality: number,
  workspace?: Workspace,
) {
  return call<AddedContentMedia>('add_content_media', {
    request: {
      sha256: entry.file.sha256,
      ext: entry.file.ext,
      name: entry.name,
      quality,
      workspace,
    },
  });
}
