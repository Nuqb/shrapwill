import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { blobPath, packRoot, readManifest } from './source-pack/store.mjs';
import { sourceRoot } from './test-support/paths.mjs';

const root = packRoot();
const motionKinds = new Set(
  readManifest('motions', { root })
    .entries.filter((m) => m.id?.startsWith('motion:text:'))
    .map((m) => m.shaderKind)
    .filter(Boolean),
);
const programs = readManifest('effects', { root }).entries.filter((e) => motionKinds.has(e.kind));
assert.ok(motionKinds.size, 'No title animation programs were installed');
assert.deepEqual(
  new Set(programs.map((e) => e.kind)),
  motionKinds,
  'Missing title animation program',
);
const server = await createServer({
  root: sourceRoot,
  logLevel: 'error',
  server: {
    host: '127.0.0.1',
    port: 0,
    strictPort: false,
    hmr: false,
    watch: { ignored: ['**/*'] },
    fs: { allow: [root, sourceRoot] },
  },
});
const url = (ref) => '/__title_test_asset/' + ref.sha256 + '.' + ref.ext;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  await server.listen();
  const page = await browser.newPage();
  await page.route('**/__title_test_asset/*', async (route) => {
    const [sha256, ext] = new URL(route.request().url()).pathname.split('/').at(-1).split('.');
    await route.fulfill({ path: blobPath({ sha256, ext }, { root }), contentType: 'image/' + ext });
  });
  await page.goto(server.resolvedUrls.local[0] + 'scripts/video-overlay-pack.html');
  const errors = [];
  for (const e of programs) {
    const textures = e.textures.map((g) => {
      const frames = g.browserFrames ?? g.files;
      // Seven sampled times exercise the effect with its original artwork
      // while bounding RAM when a movie contains hundreds of full-size frames.
      const urls = Array.from({ length: Math.min(7, frames.length) }, (_, i) =>
        url(
          frames[
            Math.round((i * (frames.length - 1)) / Math.max(1, Math.min(7, frames.length) - 1))
          ],
        ),
      );
      return { urls };
    });
    const passes = e.passes ?? [
      { body: (e.preamble ?? '') + '\n' + e.body, inputs: [0, ...textures.map((_, i) => i + 2)] },
    ];
    for (const size of [
      [128, 72],
      [96, 128],
    ]) {
      const result = await page.evaluate(
        async (recipe) => {
          const canvas = document.createElement('canvas');
          [canvas.width, canvas.height] = recipe.size;
          const ctx = canvas.getContext('2d');
          ctx.font = 'bold 18px Arial';
          ctx.fillStyle = 'white';
          ctx.fillText('Quick title', 14, 27);
          ctx.fillStyle = '#52aba0';
          ctx.fillText('Second line', 22, 52);
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
          recipe.scenes = [Array.from(image.data)];
          const { renderRecipe } = await import('/scripts/source-script/render-page.mjs');
          const { failures, change, phases } = await renderRecipe(recipe);
          if (recipe.timeDependent && phases.slice(1, -1).every((p) => p.alpha < 0.5))
            failures.push('blank throughout the middle of the animation');
          return { failures, change };
        },
        {
          kind: e.kind,
          sceneInputs: 1,
          size,
          passes,
          textures,
          timeDependent: e.implementation === 'reference-reconstruction' && e.name !== 'Reflection',
        },
      );
      if (result.failures.length) errors.push([e.kind, size, ...result.failures]);
    }
  }
  console.log(
    'Rendered',
    programs.length,
    'active text shader programs at seven phases in landscape and portrait',
    JSON.stringify(errors),
  );
  assert.equal(errors.length, 0);
} finally {
  await browser.close();
  await server.close();
}
