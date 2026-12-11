// Maps a downloaded design's categories onto the Titles browser tree
// (src/features/library/catalog/title-categories.json).
import fs from 'node:fs';
import path from 'node:path';
import { normalizedName } from '../source-title-support.mjs';

const treeFile = path.resolve(
  import.meta.dirname,
  '../../src/features/library/catalog/title-categories.json',
);
/** Broad shelves used only when nothing more specific matches. */
const BROAD = new Set(['129226']);

function flatten(nodes, parents = [], out = new Map()) {
  for (const node of nodes) {
    const names = [...parents, node.name];
    out.set(node.id, { id: node.id, path: names, depth: names.length });
    flatten(node.children ?? [], names, out);
  }
  return out;
}

let cached;
export function categoryTree() {
  cached ??= flatten(JSON.parse(fs.readFileSync(treeFile, 'utf8')));
  return cached;
}

/**
 * Best tree category for a design's {id, name} categories: a known id, else a matching
 * name; the deepest non-broad match wins. Returns {id, path} or undefined.
 */
export function mapCategory(categories, tree = categoryTree()) {
  const byName = new Map(
    [...tree.values()].map((node) => [normalizedName(node.path.at(-1)), node]),
  );
  const matches = (categories ?? [])
    .map(
      (category) =>
        tree.get(String(category.id)) ?? byName.get(normalizedName(category.name ?? '')),
    )
    .filter(Boolean);
  const ranked = matches.sort(
    (a, b) => Number(BROAD.has(a.id)) - Number(BROAD.has(b.id)) || b.depth - a.depth,
  );
  return ranked[0] ? { id: ranked[0].id, path: ranked[0].path } : undefined;
}
