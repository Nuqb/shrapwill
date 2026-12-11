// Regression check: the host adapters and the script compiler still produce byte-identical
// stages for every shipped manifest entry that uses them. Reads the original packs; writes nothing.
//   node scripts/source-script/host-regression.test.mjs
import { fromInventory } from '../source-paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { downloads, files, installation, read } from '../source-resources.mjs';
import { importHost } from '../source-host.mjs';

const sourceRoot = path.resolve(import.meta.dirname, '../..');
const json = (file) => JSON.parse(read(path.join(sourceRoot, file)));
const effectBases = {
  effects: [path.join(downloads, 'filter'), path.join(downloads, 'videoeffects')],
  filters: [path.join(downloads, 'resFilterNew')],
  overlays: [path.join(downloads, 'overlay')],
  bundled: [path.join(installation, 'resources/wfx_effect/nle_default')],
};
const usesHost = (entry) =>
  entry.passes && entry.sources?.some((source) => /-host-/.test(source.sourceFile));

function effectDirectory(kind, inventory) {
  const row = inventory.find((item) => item.kind === kind);
  if (!row) return undefined;
  return (effectBases[row.group] ?? [])
    .map((base) => path.join(base, row.source))
    .find((dir) => fs.existsSync(dir));
}
function transitionDirectory(kind, inventory) {
  const row = inventory.entries.find((item) => item.kind === kind);
  if (!row) return undefined;
  const base = row.source.startsWith('15.')
    ? path.dirname(installation)
    : path.dirname(path.dirname(downloads));
  return path.join(base, fromInventory(row.source));
}

// The effect's configuration, as the importer reads it (the script compiler needs it).
function effectConfig(all) {
  const xml = all.find((file) => path.basename(file).toLowerCase() === 'filter.xml');
  const name = xml && read(xml).match(/<ConfigFile>([^<]+)<\/ConfigFile>/)?.[1];
  const file = name && all.find((f) => path.basename(f).toLowerCase() === name.toLowerCase());
  try {
    return file ? JSON.parse(read(file)) : undefined;
  } catch {
    return undefined;
  }
}
function effectPasses(entry, all) {
  const host = importHost({
    all,
    body: entry.body,
    name: entry.originalName ?? entry.name,
    config: effectConfig(all),
    sceneInputs: 1,
  });
  if (host?.blocker) return undefined;
  if (!host) return undefined;
  if (host.bindTextures)
    host.passes[0].inputs = [0, ...entry.textures.map((_, index) => index + 2)];
  return host.passes.map((stage) => ({ ...stage, body: entry.preamble + '\n' + stage.body }));
}
function transitionPasses(entry, all) {
  const host = importHost({ all, body: entry.body, name: entry.name, sceneInputs: 2 });
  return host?.passes.map((stage) => ({ ...stage, body: entry.preamble + '\n' + stage.body }));
}

function check(entries, directoryOf, passesOf, names) {
  let checked = 0;
  for (const entry of entries.filter(usesHost)) {
    const directory = directoryOf(entry.kind);
    if (!directory || !fs.existsSync(directory)) continue;
    const candidates = [entry.name, ...names(entry)];
    // Display and original names can reach different handlers; one must reproduce the stages.
    const results = candidates
      .map((name) => passesOf({ ...entry, originalName: name }, files(directory)))
      .filter(Boolean)
      .map((passes) => JSON.stringify(passes));
    assert.ok(results.length, `${entry.kind}: adapter no longer applies`);
    assert.ok(results.includes(JSON.stringify(entry.passes)), `${entry.kind}: stages changed`);
    checked++;
  }
  return checked;
}

const effectInventory = json('docs/imported-effects-inventory.json');
const transitionInventory = json('docs/imported-local-inventory.json');
const effectNames = (entry) =>
  effectInventory.filter((row) => row.kind === entry.kind).map((row) => row.name);
const effects = check(
  json('src/features/preview/ported/effects-manifest.json'),
  (kind) => effectDirectory(kind, effectInventory),
  effectPasses,
  effectNames,
);
const transitions = check(
  json('src/features/preview/ported/manifest.json'),
  (kind) => transitionDirectory(kind, transitionInventory),
  transitionPasses,
  () => [],
);
assert.ok(effects + transitions > 0, 'no shipped host-adapter entries were checked');
console.log(`PASS: ${effects} effect and ${transitions} transition host adapters unchanged.`);
