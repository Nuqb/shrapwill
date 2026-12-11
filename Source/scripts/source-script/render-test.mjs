// Renders translated script recipes from a content pack in headless WebGL (production
// RenderGraph + fragment wrapper) at seven phases: compile, non-blank and temporal change.
// Passing packs are journalled as verified. No running editor is touched.
//   SHRAPWILL_CONTENT_PACK=<pack> node scripts/source-script/render-test.mjs [--kinds a,b]
//     [--concurrency N]   (browser pages rendering at once; default from pool.mjs)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { qaDir, sourceRoot } from '../test-support/paths.mjs';
import { blobPath, journal, packRoot, readManifest, writeManifest } from '../source-pack/index.mjs';
import { concurrencyOption, mapPool } from './pool.mjs';
import { pagePool } from './page-pool.mjs';

const argv = process.argv.slice(2);
const kinds = argv.includes('--kinds')
  ? new Set(argv[argv.indexOf('--kinds') + 1].split(','))
  : undefined;
const root = packRoot();
// Encoded: pack folders may contain spaces ("Video Editing").
const url = (reference) => encodeURI('/@fs/' + blobPath(reference, { root }).replaceAll('\\', '/'));
const timePattern = /u_global_time|global_time|current_pos|host_curve/;

export function loadRecipes() {
  return ['effects', 'transitions', 'motions']
    .flatMap((kind) => readManifest(kind, { root }).entries)
    .filter((entry) => entry.sourceType === 'script-graph' && entry.status === 'shader')
    .filter((entry) => !kinds || kinds.has(entry.kind));
}
function prepare(entry) {
  return {
    kind: entry.kind,
    name: entry.name,
    sceneInputs: entry.sceneInputs,
    passes: entry.passes,
    switchInput: entry.switchInput,
    timeDependent:
      entry.passes.some((pass) => timePattern.test(pass.body)) ||
      entry.textures.some((group) => (group.files?.length ?? 0) > 1 || group.format === 'video'),
    textures: entry.textures.map((group) => ({
      ...group,
      urls: group.format === 'video' ? group.browserFrames.map(url) : (group.files ?? []).map(url),
    })),
  };
}

/** Keeps failed recipes visibly unavailable: status names the failed check. */
function markFailures(failures) {
  // Harness problems (browser limits, crashes) say nothing about the recipe itself.
  const reasons = new Map(
    failures
      .filter((row) => !row.failures[0].startsWith('harness:'))
      .map((row) => [row.kind, row.failures[0]]),
  );
  for (const kind of ['effects', 'transitions', 'motions']) {
    const manifest = readManifest(kind, { root });
    if (!manifest.entries.some((entry) => reasons.has(entry.kind))) continue;
    const entries = manifest.entries.map((entry) => {
      if (!reasons.has(entry.kind)) return entry;
      const reason = reasons.get(entry.kind).split('\n')[0].slice(0, 80);
      journal(entry.pack.split('/')[2], { root }).append({
        pack: entry.pack,
        status: 'failed',
        reason,
      });
      return { ...entry, status: `failed-verification:${reason}` };
    });
    writeManifest(kind, entries, { root });
  }
}

async function main() {
  const recipes = loadRecipes();
  assert.ok(recipes.length, `No translated script recipes in ${root}`);
  fs.mkdirSync(qaDir, { recursive: true });
  const work = fs.mkdtempSync(path.join(qaDir, 'script-recipes-'));
  const server = await createServer({
    root: sourceRoot,
    cacheDir: path.join(work, 'vite-cache'),
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      hmr: false,
      watch: { ignored: ['**/*'] },
      fs: { allow: [sourceRoot, root] },
    },
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({
      ...(process.env.SHRAPWILL_REFERENCE_BROWSER
        ? { executablePath: process.env.SHRAPWILL_REFERENCE_BROWSER }
        : { channel: 'msedge' }),
      headless: true,
    });
    const concurrency = Math.min(concurrencyOption(argv), recipes.length);
    const pages = await pagePool(
      browser,
      `${server.resolvedUrls.local[0]}scripts/video-overlay-pack.html`,
      { size: concurrency },
    );
    const results = await mapPool(recipes, concurrency, async (entry) => {
      const row = await pages
        .run((page) =>
          page.evaluate(
            async (input) =>
              (await import('/scripts/source-script/render-page.mjs')).renderRecipe(input),
            prepare(entry),
          ),
        )
        .catch((error) => ({
          kind: entry.kind,
          failures: [`harness: ${String(error.message).split('\n')[0]}`],
        }));
      if (!row.failures.length)
        journal(entry.pack.split('/')[2], { root }).append({
          pack: entry.pack,
          status: 'verified',
        });
      return { ...row, pack: entry.pack, name: entry.name, stages: entry.passes.length };
    });
    fs.writeFileSync(path.join(work, 'results.json'), JSON.stringify(results, null, 2));
    const failures = results.filter((row) => row.failures.length);
    for (const row of results)
      console.log(
        `${row.failures.length ? 'FAIL' : 'ok  '} ${row.kind} stages=${row.stages} change=${row.change} ${row.failures.join('; ')}`,
      );
    console.log(
      `${results.length - failures.length}/${results.length} recipes passed. Results: ${work}`,
    );
    if (failures.length && argv.includes('--mark-failures')) markFailures(failures);
    if (failures.length) process.exitCode = 1;
  } finally {
    await browser?.close();
    await server.close();
  }
}

await main();
