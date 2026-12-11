// Enumerates downloaded packs that carry a host script, with their target manifest and
// scene inputs. Read-only; shipped items are recognised from the in-repo inventories.
import fs from 'node:fs';
import path from 'node:path';
import { downloads, files, read } from '../source-resources.mjs';
import { describeDefinition } from './guid-index.mjs';
import { withoutDownload } from '../source-paths.mjs';

const sourceRoot = path.resolve(import.meta.dirname, '../..');
export const scriptCategories = [
  { category: 'filter', manifest: 'effects', sceneInputs: 1 },
  { category: 'resFilterNew', manifest: 'effects', sceneInputs: 1 },
  { category: 'backgroundremoval', manifest: 'effects', sceneInputs: 1 },
  { category: 'resClipMotion', manifest: 'motions', sceneInputs: 1 },
  { category: 'transition', manifest: 'transitions', sceneInputs: 2 },
  { category: 'resSoundEffectTransition', manifest: 'transitions', sceneInputs: 2 },
];

function definitionFile(directory) {
  return files(directory)
    .filter((file) => path.basename(file).toLowerCase() === 'filter.xml')
    .sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
}

/** Pack-relative source, as used by the journals: "Download/<folder>/<category>/<pack>". */
export function packSource(directory) {
  return path.relative(path.dirname(path.dirname(downloads)), directory).replaceAll('\\', '/');
}

/** Sources already shipped in the repository manifests (kept byte-identical). */
export function shippedSources() {
  const shipped = new Set();
  const effects = JSON.parse(read(path.join(sourceRoot, 'docs/imported-effects-inventory.json')));
  for (const entry of effects)
    if (entry.kind && entry.status === 'shader')
      shipped.add(`${entry.group === 'filters' ? 'resFilterNew' : 'filter'}/${entry.source}`);
  const transitions = JSON.parse(read(path.join(sourceRoot, 'docs/imported-local-inventory.json')));
  const kinds = new Set(
    JSON.parse(read(path.join(sourceRoot, 'src/features/preview/ported/manifest.json')))
      .filter((entry) => entry.status === 'shader')
      .map((entry) => entry.kind),
  );
  for (const entry of transitions.entries)
    if (kinds.has(entry.kind)) shipped.add(withoutDownload(entry.source));
  return shipped;
}

/** Element sub-type and download category of a clip-motion pack: in, out or combo. */
export function motionTiming(directory) {
  try {
    const info = JSON.parse(read(path.join(directory, 'resinfo.json')));
    const slug = String(info.download_from?.category_slug ?? '');
    if (/_In_/i.test(slug) || info.element_sub_type === 2801) return 'in';
    if (/_Out_/i.test(slug) || info.element_sub_type === 2802) return 'out';
    return 'combo';
  } catch {
    return 'combo';
  }
}

/** Every scripted pack: {directory, category, manifest, sceneInputs, entry, source}. */
export function* scriptedPacks({ categories = scriptCategories } = {}) {
  for (const group of categories) {
    const base = path.join(downloads, group.category);
    if (!fs.existsSync(base)) continue;
    for (const item of fs.readdirSync(base, { withFileTypes: true })) {
      if (!item.isDirectory()) continue;
      const directory = path.join(base, item.name);
      const xml = definitionFile(directory);
      const pack = { ...group, directory, source: packSource(directory), name: item.name };
      if (!xml) {
        yield { ...pack, status: 'no-filter-definition' };
        continue;
      }
      const config = read(xml).match(/<ConfigFile>\s*([^<]+?)\s*<\/ConfigFile>/)?.[1];
      const confFile =
        config &&
        files(path.dirname(xml)).find(
          (file) => path.basename(file).toLowerCase() === config.toLowerCase(),
        );
      const entry = confFile && describeDefinition(path.dirname(confFile), confFile);
      if (!entry?.script) continue; // not a scripted pack: other importers handle it
      const transition = /<Transition>\s*1\s*<\/Transition>/.test(read(xml));
      yield { ...pack, entry, sceneInputs: group.sceneInputs === 2 || transition ? 2 : 1 };
    }
  }
}
