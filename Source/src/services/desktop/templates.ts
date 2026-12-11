import { call, desktop, type Workspace } from './client';
import type { LibraryCategory } from './libraryTypes';
import type { MediaAsset } from '../../types';

export type TemplateEntry = {
  id: string;
  name: string;
  /** Category ID of the template's group (Templates or Community Picks). */
  group: string;
  categories: string[];
  /** Cell outlines (frame-normalized) of one layout, for the library card. */
  diagram?: { aspect: [number, number]; cells: { index: number; points: number[][] }[] };
  /** Available layouts, such as `16:9` and `9:16`. */
  aspects: string[];
  duration: number;
  /** Media slots to replace with your own footage. */
  slots: number;
  textSlots: number;
};
export type TemplateLibrary = {
  categories: LibraryCategory[];
  templates: TemplateEntry[];
};
/** A template resolved for the open project, ready for the `insert_template` edit. */
export type PreparedTemplate = {
  name: string;
  assets: MediaAsset[];
  layers: unknown[];
  /** Clips to give a speed ramp after insertion (`[position 0..1, speed]` points). */
  retimes: { clipId: string; points: number[][] }[];
};

/** Reads the bundled template catalog; `null` outside the desktop app. */
export async function loadTemplateLibrary(): Promise<TemplateLibrary | null> {
  if (!desktop) return null;
  return call<TemplateLibrary>('template_library');
}

/** Resolves a template's layout and media for the open project. */
export function prepareTemplate(id: string) {
  return call<PreparedTemplate>('prepare_template', { id });
}

/** Imports one file immediately and returns its media ID. */
export function importMediaNow(path: string, quality: number, workspace?: Workspace) {
  return call<string>('import_media_now', { path, quality, workspace });
}
