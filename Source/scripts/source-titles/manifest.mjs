// Merges imported title entries and fonts into the content pack's manifests.
import fs from 'node:fs';
import path from 'node:path';
import { packRoot, readManifest, writeFontManifest, writeManifest } from '../source-pack/index.mjs';

/** Replaces entries with the same id or source folder; other entries are kept. */
export function upsertTitles(entries, { root } = {}) {
  if (!entries.length) return undefined;
  const ids = new Set(entries.map((entry) => entry.id));
  const sources = new Set(entries.map((entry) => entry.source));
  const kept = readManifest('titles', { root }).entries.filter(
    (entry) => !ids.has(entry.id) && !sources.has(entry.source),
  );
  return writeManifest('titles', [...kept, ...entries], { root });
}

function readFonts(root) {
  const file = path.join(packRoot(root), 'manifests', 'fonts.json');
  if (!fs.existsSync(file)) return [];
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(value) ? value : [];
}

/** Adds fonts not yet listed (by content hash) to manifests/fonts.json. */
export function upsertFonts(fonts, { root } = {}) {
  const current = readFonts(root);
  const known = new Set(current.map((font) => font.sha256));
  const added = [];
  for (const font of fonts) {
    if (known.has(font.sha256)) continue;
    known.add(font.sha256);
    added.push(font);
  }
  return added.length ? writeFontManifest([...current, ...added], { root }) : undefined;
}
