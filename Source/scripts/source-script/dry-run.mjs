// Translates every scripted pack without writing anything and reports status counts:
//   node scripts/source-script/dry-run.mjs [--refresh-index] [--json <file>] [--filter <regex>]
import fs from 'node:fs';
import path from 'node:path';
import { qaDir } from '../test-support/paths.mjs';
import { scriptedPacks, shippedSources } from './catalog.mjs';
import { loadGuidIndex } from './guid-index.mjs';
import { withoutDownload } from '../source-paths.mjs';
import { saveProbeCache, videoFrameCount } from './media.mjs';
import { translateDefinition } from './translate.mjs';
import { runtimeCoverage } from './coverage.mjs';

const argv = process.argv.slice(2);
const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
export const indexCache = path.join(qaDir, 'source-script', 'guid-index.json');

/** Status of one pack: 'translated' or the first unsupported reason. */
export function classifyPack(pack, index) {
  if (pack.status) return { status: pack.status };
  try {
    const result = translateDefinition(pack.entry, {
      index,
      sceneInputs: pack.sceneInputs,
      frameCount: videoFrameCount,
    });
    return { status: 'translated', result };
  } catch (error) {
    const reason = String(error.reason ?? `error:${error.message}`).slice(0, 140);
    return { status: knownStatus.test(reason) ? reason : `unsupported-script:${reason}` };
  }
}
const knownStatus = /^(requires-|unsupported-script:|no-script)/;

/** Runtime features a translated recipe needs beyond the shipped hosts. */
export function runtimeNeeds(result) {
  const needs = new Set();
  if (result.analysis && result.analysis !== 'incoming-person')
    needs.add(`analysis:${result.analysis}`);
  for (const { timing } of result.textures) {
    if (timing?.timing === 'fps') needs.add('texture-timing:fps');
    if (timing?.timing === 'expression') needs.add('texture-timing:expression');
    if (timing?.timing === 'progress' && timing.span !== undefined)
      needs.add('texture-timing:progress-span');
  }
  return [...needs];
}

function summarize(rows) {
  const counts = {};
  const families = {};
  for (const row of rows) {
    counts[row.status] = (counts[row.status] || 0) + 1;
    const family = row.status.replace(/:.*/, '');
    families[family] = (families[family] || 0) + 1;
  }
  const sorted = (object) => Object.fromEntries(Object.entries(object).sort((a, b) => b[1] - a[1]));
  return { total: rows.length, families: sorted(families), counts: sorted(counts) };
}

async function main() {
  const index = loadGuidIndex({ cacheFile: indexCache, refresh: argv.includes('--refresh-index') });
  const filter = option('--filter') && new RegExp(option('--filter'), 'i');
  const rows = [];
  const shipped = shippedSources();
  for (const pack of scriptedPacks()) {
    if (filter && !filter.test(pack.source)) continue;
    if (shipped.has(withoutDownload(pack.source))) {
      rows.push({ source: pack.source, manifest: pack.manifest, status: 'shipped-in-repository' });
      continue;
    }
    const started = Date.now();
    const { status, result } = classifyPack(pack, index);
    if (argv.includes('--progress') && Date.now() - started > 2000)
      console.error(`slow ${Date.now() - started}ms ${pack.source} ${status}`);
    rows.push({
      source: pack.source,
      manifest: pack.manifest,
      status,
      stages: result?.passes.length,
      textures: result?.textures.length,
      needs: result && runtimeNeeds(result),
    });
  }
  saveProbeCache();
  const summary = summarize(rows);
  const translated = rows.filter((row) => row.status === 'translated');
  summary.translatedWithoutNewRuntimeFeatures = translated.filter(
    (row) => !row.needs.length,
  ).length;
  summary.runtimeNeeds = {};
  for (const need of translated.flatMap((row) => row.needs))
    summary.runtimeNeeds[need] = (summary.runtimeNeeds[need] || 0) + 1;
  // Recipes the shipped hosts run, and the features the others still wait for.
  summary.runtimeCoverage = runtimeCoverage(rows);
  const out = option('--json');
  if (out) fs.writeFileSync(out, JSON.stringify({ summary, rows }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename))
  await main();
