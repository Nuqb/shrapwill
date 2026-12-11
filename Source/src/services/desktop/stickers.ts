import { call, desktop, type Workspace } from './client';
import type { LibraryCategory } from './libraryTypes';

export type StickerCategory = LibraryCategory;
export type Sticker = {
  id: string;
  name: string;
  categories: string[];
  /** Path relative to the library root. */
  file: string;
  thumbnail?: string;
  kind: 'video' | 'image';
};
export type StickerLibrary = {
  root: string;
  categories: StickerCategory[];
  stickers: Sticker[];
};

/** Reads the local sticker library catalog; `null` when no library is installed. */
export async function loadStickerLibrary(): Promise<StickerLibrary | null> {
  if (!desktop) return null;
  return call<StickerLibrary | null>('sticker_library');
}

/** Adds a library sticker to the project's media and returns its media ID. */
export function importSticker(id: string, quality: number, workspace?: Workspace) {
  return call<string>('import_sticker', { id, quality, workspace });
}
