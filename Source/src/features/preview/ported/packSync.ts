import { contentManifest, onContentPackLoaded } from '../../../services/desktop/contentPack';
import { installPackPrograms } from './registry';

/** Content-pack manifests that list GPU recipes for effects, overlays, transitions and clip motions. */
export const recipeManifests = ['effects', 'overlays', 'transitions', 'motions'] as const;

function installLoadedRecipes() {
  installPackPrograms(recipeManifests.flatMap((kind) => contentManifest(kind)?.entries ?? []));
}

/** Keeps the recipe registry in step with the loaded content pack; returns an unsubscribe. */
export function watchPackPrograms() {
  installLoadedRecipes();
  return onContentPackLoaded(installLoadedRecipes);
}
