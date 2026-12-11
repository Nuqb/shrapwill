// Static text styles from an installed editor become plain Shrapwill title presets in
// src/features/library/catalog/titles.json. Identifiers depend on the paint content, so
// repeated runs never duplicate or rename existing presets.
import fs from 'node:fs';
import path from 'node:path';
import { installation, read } from '../source-resources.mjs';
import {
  convertStyle,
  fingerprint,
  normalizedName,
  unsupportedStyle,
} from '../source-title-support.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const catalogPath = path.join(root, 'src/features/library/catalog/titles.json');

function importStyle(entry, state) {
  const file = path.join(state.styleRoot, path.basename(entry.config));
  const text = JSON.parse(JSON.parse(read(file)).TextStyle);
  const record = {
    type: 'text-style',
    name: entry.title,
    category: entry.category,
    source: path.basename(file),
  };
  const reason = unsupportedStyle(text);
  if (reason) return { ...record, status: 'pending', reason };
  const design = convertStyle(text);
  const style = `fx_text_${fingerprint(design).slice(0, 16)}`;
  const { catalog, names, signatures } = state;
  if (catalog.some((preset) => preset.style === style && preset.name === entry.title))
    return { ...record, status: 'imported', style, fingerprint: fingerprint(design) };
  const duplicate = names.has(normalizedName(entry.title)) || signatures.has(fingerprint(design));
  // A plain face without a treatment is already offered by Simple title.
  if (entry.title === 'Text_style_none' || duplicate)
    return { ...record, status: 'duplicate', style };
  catalog.push({
    style,
    name: entry.title,
    sample: 'YOUR STORY',
    category: entry.category,
    ...design,
  });
  names.add(normalizedName(entry.title));
  signatures.add(fingerprint(design));
  return { ...record, status: 'imported', style, fingerprint: fingerprint(design) };
}

/** Imports installed static text styles into the catalog; returns their inventory records. */
export function importTextStyles() {
  const catalog = JSON.parse(read(catalogPath));
  const state = {
    catalog,
    names: new Set(catalog.map((entry) => normalizedName(entry.name))),
    signatures: new Set(
      catalog.map(({ name, style, sample, category, ...design }) => fingerprint(design)),
    ),
    styleRoot: path.join(
      process.env.SHRAPWILL_SOURCE_INSTALLATION || installation,
      'configs/TextStyle',
    ),
  };
  const settings = path.join(state.styleRoot, 'default_setting.json');
  if (!fs.existsSync(settings)) return undefined;
  const records = JSON.parse(read(settings)).map((entry) => importStyle(entry, state));
  fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
  return records;
}
