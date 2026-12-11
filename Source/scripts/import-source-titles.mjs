// Imports downloaded layered title designs and text animation presets into the external
// content pack (manifests/titles.json, manifests/fonts.json, journal/titles.jsonl).
// Downloaded folders are only read; nothing ported is written to the repository.
//
//   node scripts/import-source-transitions-titles.mjs --dry-run [--inventory] [--report out.json]
//   node scripts/import-source-transitions-titles.mjs [--root <pack>] [--limit N] [--packs a,b] [--force]
//   node scripts/import-source-transitions-titles.mjs --styles      (installed static text styles)
//
// Options: --source <download folder> (else SHRAPWILL_SOURCE_DOWNLOADS or the
// configured download folder), --kinds title,animation, --ffmpeg <ffmpeg.exe> (else
// SHRAPWILL_TEST_FFMPEG), --media-cache <file.json> (reuse media measurements). The pack root defaults to SHRAPWILL_CONTENT_PACK, then
// H:/Video Editing/Shrapwill Content. Imports resume from the journal unless --force;
// --force-changed re-imports only journaled folders whose support status or reasons would
// now differ from their manifest entry (checked by converting without storing first).
import fs from 'node:fs';
import path from 'node:path';
import { downloads } from './source-resources.mjs';
import { packRoot } from './source-pack/index.mjs';
import { mediaTools } from './source-titles/media.mjs';
import { runKind } from './source-titles/run.mjs';
import { summarize, writeInventory } from './source-titles/summary.mjs';
import { importTextStyles } from './source-titles/text-styles.mjs';

const repository = path.resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name) => {
  const at = argv.indexOf(name);
  return at < 0 ? undefined : argv[at + 1];
};

function list(value) {
  return value
    ? new Set(
        value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      )
    : undefined;
}

function names() {
  const file = option('--packs-file');
  if (file) return new Set(JSON.parse(fs.readFileSync(file, 'utf8')));
  return list(option('--packs'));
}

/** Optional media measurement cache (developer reruns); keyed by file path, size and time. */
function readCache(file) {
  if (!file) return undefined;
  return new Map(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []);
}
function writeCache(file, cache) {
  if (file && cache) fs.writeFileSync(file, JSON.stringify([...cache]));
}

function progress(result) {
  const status = result.error ? `failed: ${result.error}` : result.support.status;
  process.stderr.write(`${result.kind}/${result.pack}: ${status}\n`);
}

async function main() {
  if (flag('--styles')) {
    console.log(JSON.stringify(importTextStyles() ?? 'No installed text styles found.', null, 2));
    return;
  }
  const dryRun = flag('--dry-run');
  const options = {
    dryRun,
    root: packRoot(option('--root')),
    tools: mediaTools(option('--ffmpeg')),
    force: flag('--force'),
    forceChanged: flag('--force-changed'),
    limit: Number(option('--limit')) || 0,
    names: names(),
    onResult: flag('--quiet') ? undefined : progress,
    mediaCache: readCache(option('--media-cache')),
  };
  const source = option('--source') || downloads;
  const kinds = [...(list(option('--kinds')) ?? new Set(['title', 'animation']))];
  const results = [];
  for (const kind of kinds) results.push(...(await runKind(source, kind, options)));
  writeCache(option('--media-cache'), options.mediaCache);
  const summary = summarize(results);
  if (option('--report'))
    fs.writeFileSync(option('--report'), JSON.stringify(results.map(reportRow), null, 1));
  if (flag('--inventory'))
    writeInventory(path.join(repository, 'docs/imported-title-inventory.json'), results, summary);
  console.log(
    JSON.stringify({ dryRun, root: dryRun ? undefined : options.root, ...summary }, null, 2),
  );
}

function reportRow({ pack, kind, support, entry }) {
  return {
    pack,
    kind,
    id: entry?.id,
    source: entry?.source,
    ...support,
    template: entry?.template,
  };
}

await main();
