// Read-only index from GLEffect GUIDs to local effect definitions (.conf / filter.xml),
// covering the installed base filters and the downloaded effect packs.
import fs from 'node:fs';
import path from 'node:path';
import { downloads, installation, read } from '../source-resources.mjs';

export const indexedCategories = [
  'filter',
  'transition',
  'resFilterNew',
  'resClipMotion',
  'resSoundEffectTransition',
  'backgroundremoval',
  'overlay',
  'videoeffects',
  'arstickers',
  'resMuscle',
  'resAIEffect',
  'resAiFilter',
  'openFxeffects',
];

function* walk(directory, depth) {
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (depth > 0) yield* walk(full, depth - 1);
    } else yield full;
  }
}

function parseJson(file) {
  try {
    return JSON.parse(read(file));
  } catch {
    return undefined;
  }
}

/** One definition directory: its config, shader, script and textures. */
export function describeDefinition(directory, confFile) {
  const config = parseJson(confFile);
  if (!config) return undefined;
  const sibling = (name) => {
    if (!name) return undefined;
    const file = path.join(directory, name);
    if (fs.existsSync(file)) return file;
    const lower = name.toLowerCase();
    const match = fs.readdirSync(directory).find((item) => item.toLowerCase() === lower);
    return match && path.join(directory, match);
  };
  return {
    guid: String(config.GUID ?? '').toUpperCase(),
    directory,
    conf: confFile,
    config,
    shader: sibling(config.OPENGL),
    vertex: sibling(config.OPENGL_VERTEX),
    script: sibling(config.OPENGL_EFFECT),
    transition: config.TRANSITION === '1' || config.TRANSITION === 1,
  };
}

function addDirectory(index, directory) {
  for (const file of fs.readdirSync(directory)) {
    if (!file.toLowerCase().endsWith('.conf')) continue;
    const definition = describeDefinition(directory, path.join(directory, file));
    if (!definition?.guid || index.has(definition.guid)) continue;
    index.set(definition.guid, definition);
  }
}

/**
 * GUID index with the definition folders cached in the QA folder. The cache only lists
 * folders; definitions are re-read, so it never stands in for the original files.
 */
export function loadGuidIndex({ cacheFile, refresh = false } = {}) {
  if (cacheFile && !refresh && fs.existsSync(cacheFile)) {
    const index = new Map();
    for (const [guid, directory, conf] of JSON.parse(fs.readFileSync(cacheFile, 'utf8'))) {
      if (!fs.existsSync(conf)) continue;
      const definition = describeDefinition(directory, conf);
      if (definition?.guid === guid) index.set(guid, definition);
    }
    return index;
  }
  const index = buildGuidIndex();
  if (cacheFile) {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    const rows = [...index.values()].map((entry) => [entry.guid, entry.directory, entry.conf]);
    fs.writeFileSync(cacheFile, JSON.stringify(rows));
  }
  return index;
}

/** Builds GUID -> definition. Installed base filters win over downloaded copies. */
export function buildGuidIndex({ roots } = {}) {
  const index = new Map();
  const bases = roots ?? [
    { directory: path.join(installation, 'resources/wfx_effect'), depth: 5 },
    ...indexedCategories.map((category) => ({
      directory: path.join(downloads, category),
      depth: 4,
    })),
  ];
  const directories = new Set();
  for (const base of bases)
    for (const file of walk(base.directory, base.depth))
      if (file.toLowerCase().endsWith('.conf')) directories.add(path.dirname(file));
  // Shallow pack folders first so the primary Data folder beats aspect-ratio variants.
  const ordered = [...directories].sort(
    (a, b) => a.split(path.sep).length - b.split(path.sep).length || a.localeCompare(b),
  );
  for (const directory of ordered) addDirectory(index, directory);
  return index;
}
