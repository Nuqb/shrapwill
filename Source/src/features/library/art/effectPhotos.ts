import catalog from './effect-photo-catalog.json';
import artwork from './effect-artwork.json';
import { currentIdentifier } from '../../../services/importedIdentifiers';

const photos: Readonly<Record<string, string>> = catalog;
const folder = 'effect-photos/';
// Each entry identifies a graphic and a frame where its artwork is visible on a plain background.
const artworkFrames: Readonly<Record<string, number>> = artwork;
export const artworkBackdrop = 'effect-preview-matte.svg';

export function artworkFrame(kind: string) {
  const current = currentIdentifier(kind);
  return Object.hasOwn(artworkFrames, current) ? artworkFrames[current] : undefined;
}

export function effectSamplePath(
  effect: { originalEffect: string; cover?: unknown; hasArtwork?: boolean },
  category: string,
) {
  return effect.cover || effect.hasArtwork || artworkFrame(effect.originalEffect) !== undefined
    ? artworkBackdrop
    : effectPhotoPath(category);
}

export function effectPhotoPath(category: string) {
  const slug = photos[category] ?? catalog.All;
  return `${folder}${slug}.webp`;
}

export function effectPhotoUrl(path?: string) {
  return path === artworkBackdrop ||
    (path?.startsWith(folder) && /^effect-photos\/[a-f0-9]+\.webp$/.test(path))
    ? import.meta.env.BASE_URL + path
    : undefined;
}
