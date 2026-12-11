// Renders content-pack video-overlay recipes with the production WebGL fragment wrapper in a
// headless browser. Checks compilation, transition endpoints and visible overlay output, and
// journals "verified" packs. Usage (no running editor is touched):
//   SHRAPWILL_CONTENT_PACK=<pack> node scripts/video-overlay-pack-test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { qaDir, sourceRoot } from './test-support/paths.mjs';
import { blobPath, journal, packRoot, readManifest } from './source-pack/index.mjs';

const pack = packRoot();
const recipes = ['overlays', 'effects', 'transitions'].flatMap((kind) =>
  readManifest(kind, { root: pack }).entries.filter((entry) =>
    ['video-overlay', 'media-recipe'].includes(entry.sourceType),
  ),
);
assert.ok(recipes.length, `No video-overlay recipes in ${pack}`);
const url = (ref) => encodeURI('/@fs/' + blobPath(ref, { root: pack }).replaceAll('\\', '/'));
const prepared = recipes.map((entry) => ({
  kind: entry.kind,
  sceneInputs: entry.sceneInputs,
  source: `${entry.preamble}\n${entry.body}`,
  frames: entry.textures.map((group) =>
    group.format === 'video' ? group.browserFrames.map(url) : group.files.map(url),
  ),
}));

fs.mkdirSync(qaDir, { recursive: true });
const work = fs.mkdtempSync(path.join(qaDir, 'video-overlay-pack-'));
const server = await createServer({
  root: sourceRoot,
  cacheDir: path.join(work, 'vite-cache'),
  server: {
    host: '127.0.0.1',
    port: 0,
    hmr: false,
    watch: { ignored: ['**/*'] },
    fs: { allow: [sourceRoot, pack] },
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
  const page = await browser.newPage();
  await page.goto(`${server.resolvedUrls.local[0]}scripts/video-overlay-pack.html`);
  const results = [];
  for (const recipe of prepared)
    results.push(
      await page.evaluate(
        async (input) =>
          (await import('/scripts/video-overlay-pack-render.mjs')).renderRecipe(input),
        recipe,
      ),
    );
  fs.writeFileSync(path.join(work, 'results.json'), JSON.stringify(results, null, 2));
  const failures = results.filter((row) => row.failures.length);
  for (const row of results) {
    const entry = recipes.find((item) => item.kind === row.kind);
    const category = entry.pack?.split('/')[2] ?? 'unknown';
    if (!row.failures.length)
      journal(category, { root: pack }).append({ pack: entry.pack, status: 'verified' });
  }
  console.log(
    JSON.stringify(results.map(({ kind, failures, diffs }) => ({ kind, failures, diffs }))),
  );
  assert.equal(failures.length, 0, JSON.stringify(failures, null, 2));
  console.log(`PASS: ${results.length} content-pack recipes rendered. Results: ${work}`);
} finally {
  await browser?.close();
  await server.close();
}
