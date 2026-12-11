// Classifies and imports VideoOverlay packs (overlays, effects, media transitions) into the
// external content pack. Nothing is written to the repository.
//
//   node scripts/import-source-transitions-video-overlays.mjs --dry-run [--no-probe]
//   node scripts/import-source-transitions-video-overlays.mjs --overlays 10 --transitions 10 [--effects 0]
//   node scripts/import-source-transitions-video-overlays.mjs --all
//   node scripts/import-source-transitions-video-overlays.mjs --relabel-effects-inventory
//
// SHRAPWILL_CONTENT_PACK selects the pack root (default H:/Video Editing/Shrapwill Content).
// Imports resume: packs whose journal already records "imported" or "verified" are skipped,
// and a pack is journaled only after its manifest entry has been written.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  downloads,
  installation,
  files,
  read,
  metadata,
  displayName,
  primaryShader,
} from './source-resources.mjs';
import { importMediaTransition, probeVideo } from './source-media-transitions.mjs';
import {
  definitionStatus,
  videoOverlayBounds,
  videoOverlayLayout,
  videoOverlayProgram,
} from './source-video-overlay.mjs';
import { packStore } from './source-pack-media.mjs';
import { journal, packRoot, upsertManifest } from './source-pack/index.mjs';
import { fromInventory, withoutDownload } from './source-paths.mjs';

const root = path.resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const limit = (name) => {
  if (flag('--all')) return Infinity;
  const at = argv.indexOf(name);
  return at < 0 ? 0 : Math.max(0, Number(argv[at + 1]) || 0);
};
/** Manifest entries are written in batches; each batch is journaled after it is written. */
const flushEvery = 10;
const groups = [
  { name: 'overlays', categories: ['overlay'], manifest: 'overlays', sceneInputs: 1 },
  { name: 'effects', categories: ['filter', 'resFilterNew'], manifest: 'effects', sceneInputs: 1 },
  { name: 'transitions', categories: ['transition'], manifest: 'transitions', sceneInputs: 2 },
];

function definitionFile(directory) {
  return files(directory)
    .filter((file) => path.basename(file).toLowerCase() === 'filter.xml')
    .sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
}

function videoOverlayStatus(definition, all, { sceneInputs, probe }) {
  const layout = videoOverlayLayout(definition, all);
  if (layout.status) return { status: layout.status };
  if (sceneInputs === 2 && !layout.matte)
    return { status: 'videooverlay-transition-without-matte' };
  if (sceneInputs === 1 && !layout.color && !layout.solid)
    return { status: 'videooverlay-matte-only' };
  if (!probe) return { status: 'importable', layout };
  try {
    return { status: videoOverlayBounds(layout, probeVideo), layout };
  } catch (error) {
    return { status: `videooverlay-unbounded-media`, reason: error.message };
  }
}

/** Status of one pack directory for a group; never writes. */
function classify(directory, { sceneInputs, probe }) {
  const xml = definitionFile(directory);
  if (!xml) return { status: 'no-filter-definition' };
  const definition = read(xml);
  const all = files(path.dirname(xml));
  const special = definitionStatus(definition);
  const base = { xml, all, definition };
  if (special === 'videooverlay')
    return { ...base, ...videoOverlayStatus(definition, all, { sceneInputs, probe }) };
  if (special === 'image-alpha-transition' && sceneInputs === 2)
    return { ...base, status: 'importable', imageMask: true };
  if (special) return { ...base, status: special };
  if (sceneInputs === 2)
    return { ...base, status: primaryShader(all) ? 'shader-program' : 'no-glsl-source' };
  return { ...base, status: 'gpu-program' };
}

function transitionPacks() {
  const inventory = JSON.parse(read(path.join(root, 'docs/imported-local-inventory.json')));
  const shipped = new Set(
    JSON.parse(read(path.join(root, 'src/features/preview/ported/manifest.json'))).map(
      (entry) => entry.kind,
    ),
  );
  const download = path.dirname(path.dirname(downloads));
  return inventory.entries
    .filter((entry) => withoutDownload(entry.source).startsWith('transition/'))
    .filter((entry) => !shipped.has(entry.kind))
    .map((entry) => ({ ...entry, source: fromInventory(entry.source) }))
    .map((entry) => ({ directory: path.join(download, entry.source), entry }));
}

function groupPacks(group) {
  if (group.sceneInputs === 2) return transitionPacks();
  return group.categories.flatMap((category) => {
    const base = path.join(downloads, category);
    if (!fs.existsSync(base)) return [];
    return fs
      .readdirSync(base, { withFileTypes: true })
      .filter((item) => item.isDirectory())
      .map((item) => ({ directory: path.join(base, item.name), category }));
  });
}

// Same form as the journals, e.g. "Download/<folder>/overlay/<pack>".
function relative(directory) {
  return path.relative(path.dirname(path.dirname(downloads)), directory).replaceAll('\\', '/');
}

function overlayEntry(pack, result, store) {
  const info = metadata(pack.directory);
  const key = createHash('sha256')
    .update(fs.readFileSync(result.xml))
    .update(relative(pack.directory))
    .digest('hex');
  const slug = info.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const program = videoOverlayProgram(result.layout, { sceneInputs: 1, store });
  return {
    kind: `fx_${slug}_${key.slice(0, 8)}`,
    name: displayName(info.name),
    category: info.category,
    family: 'effect',
    status: 'shader',
    sourceType: 'video-overlay',
    sceneInputs: 1,
    params: ['global_time', 'total_time'],
    defaults: {},
    ...program,
    sources: [store.source(result.xml, 'definition'), ...program.sources],
    aliasOf: '',
    legacy: false,
  };
}

/** The pack's own thumbnail as a library cover, when it has one. */
function cover(directory, store) {
  const file = path.join(directory, 'thumbnail.png');
  return fs.existsSync(file) ? { cover: store.cover(file) } : {};
}

function importPack(pack, result, { group, store }) {
  const provenance = { pack: relative(pack.directory), ...cover(pack.directory, store) };
  if (group.sceneInputs === 1) return { ...overlayEntry(pack, result, store), ...provenance };
  const entry = importMediaTransition(pack.entry, result.all, store);
  if (!entry) throw Error('not a media transition');
  return { ...entry, category: metadata(pack.directory).category, ...provenance };
}

function journalCategory(group, pack) {
  return pack.category ?? group.categories[0];
}

/** Collects imported entries and writes them to the manifest before journaling them. */
function batchWriter(group, packDirectory) {
  const journals = new Map();
  const journalFor = (category) => {
    if (!journals.has(category)) journals.set(category, journal(category, { root: packDirectory }));
    return journals.get(category);
  };
  let pending = [];
  const flush = () => {
    if (!pending.length) return;
    const entries = pending.map(({ entry }) => entry);
    upsertManifest(group.manifest, entries, { root: packDirectory });
    for (const { category, entry } of pending)
      journalFor(category).append({ pack: entry.pack, status: 'imported' });
    pending = [];
  };
  return {
    done: (category, pack) => ['imported', 'verified'].includes(journalFor(category).status(pack)),
    add(category, entry) {
      pending.push({ category, entry });
      if (pending.length >= flushEvery) flush();
    },
    fail: (category, pack, reason) =>
      journalFor(category).append({ pack, status: 'failed', reason }),
    flush,
  };
}

function runGroup(group, { dryRun, probe, take, store, pack: packDirectory, counts }) {
  const imported = [];
  const writer = batchWriter(group, packDirectory);
  const count = (status) => {
    counts[`${group.name}:${status}`] = (counts[`${group.name}:${status}`] || 0) + 1;
  };
  for (const pack of groupPacks(group)) {
    if (!dryRun && imported.length >= take) break;
    const category = journalCategory(group, pack);
    const name = relative(pack.directory);
    if (writer.done(category, name)) {
      count('already-imported');
      continue;
    }
    const result = classify(pack.directory, { sceneInputs: group.sceneInputs, probe });
    count(result.status);
    if (dryRun || result.status !== 'importable') continue;
    try {
      const entry = importPack(pack, result, { group, store });
      writer.add(category, entry);
      imported.push(entry);
    } catch (error) {
      writer.fail(category, name, error.message);
    }
  }
  writer.flush();
  return imported;
}

const effectBases = {
  effects: ['filter', 'videoeffects'].map((name) => path.join(downloads, name)),
  filters: [path.join(downloads, 'resFilterNew')],
  overlays: [path.join(downloads, 'overlay')],
  body: ['arstickers', 'resMuscle'].map((name) => path.join(downloads, name)),
  bundled: [path.join(installation, 'resources/wfx_effect/nle_default')],
};
/** Rewrites only formerly mislabelled 'multi-pass-definition' rows of the effects inventory. */
function relabelEffectsInventory() {
  const file = path.join(root, 'docs/imported-effects-inventory.json');
  const inventory = JSON.parse(read(file));
  for (const entry of inventory.filter((item) => item.status === 'multi-pass-definition')) {
    const directory = (effectBases[entry.group] ?? [])
      .map((base) => path.join(base, entry.source))
      .find((candidate) => fs.existsSync(candidate));
    const xml = directory && definitionFile(directory);
    if (xml) entry.status = definitionStatus(read(xml)) ?? entry.status;
  }
  fs.writeFileSync(file, JSON.stringify(inventory, null, 2) + '\n');
  const statuses = {};
  for (const entry of inventory) statuses[entry.status] = (statuses[entry.status] || 0) + 1;
  return statuses;
}

function main() {
  if (flag('--relabel-effects-inventory')) {
    console.log(JSON.stringify(relabelEffectsInventory(), null, 2));
    return;
  }
  const dryRun = flag('--dry-run');
  const pack = packRoot();
  const store = dryRun ? undefined : packStore(pack);
  const counts = {};
  const imported = {};
  for (const group of groups) {
    const take = limit(`--${group.name}`);
    if (!dryRun && !take) continue;
    const options = { dryRun, probe: !flag('--no-probe'), take, store, pack, counts };
    imported[group.name] = runGroup(group, options).map((entry) => entry.kind);
  }
  console.log(
    JSON.stringify({ dryRun, pack: dryRun ? undefined : pack, counts, imported }, null, 2),
  );
}

main();
