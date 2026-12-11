// Renders translated recipes with the native GPU helper (`--reference-es`, production
// ANGLE) and with the WebGL harness from the same patterned inputs, then compares the
// seven phases. Uses a copy of the helper in a QA folder; no running editor is touched.
//   SHRAPWILL_CONTENT_PACK=<pack> node scripts/source-script/native-check.mjs [--kinds a,b]
//     [--concurrency N]   (native helper processes and browser pages at once)
// Recipes are split into N groups, each with its own shader folder and helper process.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { qaDir, sourceRoot } from '../test-support/paths.mjs';
import { blobPath, packRoot, readManifest } from '../source-pack/index.mjs';
import { runnable } from './coverage.mjs';
import { concurrencyOption, mapPool, shards } from './pool.mjs';
import { pagePool } from './page-pool.mjs';

const argv = process.argv.slice(2);
// Without --kinds: every translated recipe the native helper can schedule as-is.
const kinds = argv.includes('--kinds')
  ? new Set(argv[argv.indexOf('--kinds') + 1].split(','))
  : undefined;
const root = packRoot();
const [width, height] = [128, 72];
const work = fs.mkdtempSync(path.join(qaDir, 'script-native-'));
const concurrency = concurrencyOption(argv);

function helper() {
  const buildRoots = [
    path.join(sourceRoot, 'target/debug/build'),
    process.env.CARGO_TARGET_DIR && path.join(process.env.CARGO_TARGET_DIR, 'debug/build'),
  ].filter(Boolean);
  const candidates = buildRoots
    .filter((dir) => fs.existsSync(dir))
    .flatMap((dir) =>
      fs
        .readdirSync(dir)
        .filter((name) => name.startsWith('cutline-core-'))
        .map((name) => path.join(dir, name, 'out/transition-gpu.exe')),
    )
    .filter((file) => fs.existsSync(file))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!candidates.length) throw Error('Build the core GPU helper first.');
  const renderer = path.join(work, 'transition-gpu.exe');
  fs.copyFileSync(candidates[0], renderer);
  for (const name of ['libEGL.dll', 'libGLESv2.dll'])
    fs.copyFileSync(
      path.join(sourceRoot, 'src-tauri/binaries/ported-angle', name),
      path.join(work, name),
    );
  for (const name of [
    'onnxruntime.dll',
    'onnxruntime_providers_shared.dll',
    'human_segmentation_pphumanseg_2023mar.onnx',
    'face_detection_yunet_2023mar.onnx',
  ])
    fs.copyFileSync(
      path.join(sourceRoot, 'src-tauri/binaries/vision', name),
      path.join(work, name),
    );
  return renderer;
}

/** Patterned top-down RGBA scene: gradient with squares (distinct per scene). */
function scene(seed) {
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const square = (Math.floor(x / 16) + Math.floor(y / 16) + seed) % 3 === 0;
      pixels[i] = square ? 230 : (x * 2 + seed * 70) % 256;
      pixels[i + 1] = square ? 40 : (y * 3 + seed * 30) % 256;
      pixels[i + 2] = (128 + seed * 90) % 256;
      pixels[i + 3] = 255;
    }
  return pixels;
}
const fileName = (reference) => `${reference.sha256}.${reference.ext}`;

function writeRecipe(entry, shaders) {
  const textures = entry.textures.map((group) => {
    const files = (group.files ?? []).map((reference) => {
      fs.copyFileSync(blobPath(reference, { root }), path.join(shaders, fileName(reference)));
      return fileName(reference);
    });
    return { ...group, files, browserFrames: undefined };
  });
  fs.writeFileSync(path.join(shaders, `${entry.kind}.frag`), `${entry.preamble}\n${entry.body}`);
  fs.writeFileSync(
    path.join(shaders, `${entry.kind}.frag.json`),
    JSON.stringify({
      sceneInputs: entry.sceneInputs,
      textures,
      passes: entry.passes,
      analysis: entry.analysis,
    }),
  );
}

/**
 * Person masks the native helper computes for the patterned scenes, so both sides of the
 * comparison sample the same mask (the browser harness has no local model).
 */
function personMasks(renderer, scenes) {
  const mask = (scene) => {
    const input = path.join(work, 'analysis.rgba');
    const output = path.join(work, 'analysis.json');
    const bottomUp = Buffer.alloc(scene.length);
    const row = width * 4;
    for (let y = 0; y < height; y++)
      scene.copy(bottomUp, (height - 1 - y) * row, y * row, y * row + row);
    fs.writeFileSync(input, bottomUp);
    execFileSync(renderer, ['--analyze', 'person', String(width), String(height), input, output], {
      windowsHide: true,
      timeout: 120000,
      stdio: 'pipe',
    });
    return JSON.parse(fs.readFileSync(output, 'utf8')).mask;
  };
  const [outgoing, incoming] = scenes.map(mask);
  return { 'source-person': outgoing, 'outgoing-person': outgoing, 'incoming-person': incoming };
}

/**
 * Renders each recipe in WebGL and hands it to `onResult` straight away, so only the
 * caller's summary (not seven frames per recipe) is kept in memory.
 */
async function webgl(entries, scenes, masks, onResult) {
  const images = new Map();
  const server = await createServer({
    root: sourceRoot,
    plugins: [
      {
        name: 'validation-textures',
        configureServer(server) {
          server.middlewares.use((request, response, next) => {
            const file = images.get(request.url);
            if (!file) return next();
            response.end(fs.readFileSync(file));
          });
        },
      },
    ],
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
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    await server.listen();
    const size = Math.min(concurrency, entries.length);
    const pages = await pagePool(
      browser,
      `${server.resolvedUrls.local[0]}scripts/video-overlay-pack.html`,
      { size },
    );
    // Chromium's fs URL may be rewritten to Vite's index page for a pack on
    // another Windows drive. Serve the manifest-listed images as actual bytes.
    const url = (reference) => {
      const pathname = '/validation-textures/' + fileName(reference);
      images.set(pathname, blobPath(reference, { root }));
      return pathname;
    };
    const sceneArrays = scenes.map((pixels) => Array.from(pixels));
    await mapPool(entries, size, async (entry) => {
      const recipe = {
        kind: entry.kind,
        sceneInputs: entry.sceneInputs,
        passes: entry.passes,
        personMask: masks[entry.analysis],
        textures: entry.textures.map((group) => ({
          ...group,
          urls:
            group.format === 'video' ? group.browserFrames.map(url) : (group.files ?? []).map(url),
        })),
        scenes: sceneArrays,
        size: [width, height],
        timing: { duration: 1, fps: 30 },
      };
      const result = await pages
        .run((page) =>
          page.evaluate(
            async (input) =>
              (await import('/scripts/source-script/render-page.mjs')).renderRecipe(input),
            recipe,
          ),
        )
        .catch((error) => ({
          failures: [`harness: ${String(error.message).split('\n')[0]}`],
        }));
      onResult(entry, result);
    });
  } finally {
    await browser.close();
    await server.close();
  }
}

function compare(native, browser) {
  // Native output is top-down; WebGL readPixels is bottom-up.
  let sum = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let c = 0; c < 3; c++)
        sum += Math.abs(
          native[(y * width + x) * 4 + c] - browser[((height - 1 - y) * width + x) * 4 + c],
        );
  return sum / (width * height * 3);
}

async function main() {
  const entries = ['effects', 'transitions', 'motions']
    .flatMap((kind) => readManifest(kind, { root }).entries)
    .filter((entry) =>
      kinds
        ? kinds.has(entry.kind)
        : entry.sourceType === 'script-graph' && entry.status === 'shader' && runnable(entry),
    );
  const scenes = [scene(0), scene(1)];
  fs.writeFileSync(path.join(work, 'a.rgba'), scenes[0]);
  fs.writeFileSync(path.join(work, 'b.rgba'), scenes[1]);
  const renderer = helper();
  const output = path.join(work, 'native');
  const ffmpeg =
    process.env.SHRAPWILL_FFMPEG ||
    path.join(sourceRoot, 'src-tauri/binaries/ffmpeg-x86_64-pc-windows-msvc.exe');
  const groups = shards(entries, concurrency);
  const helperFailures = await mapPool(groups, groups.length, async (group, index) => {
    const shaders = path.join(work, `shaders-${index}`);
    fs.mkdirSync(shaders, { recursive: true });
    group.forEach((entry) => writeRecipe(entry, shaders));
    try {
      await promisify(execFile)(
        renderer,
        [
          '--reference-es',
          shaders,
          path.join(work, 'a.rgba'),
          path.join(work, 'b.rgba'),
          output,
          String(width),
          String(height),
          ffmpeg,
        ],
        { windowsHide: true, timeout: 600000 + group.length * 10000, maxBuffer: 64 << 20 },
      );
      return undefined;
    } catch (error) {
      // Recipes the group did render are still compared; missing outputs fail below.
      return `native group ${index}: ${String(error.message).split('\n')[0]}`;
    }
  });
  for (const failure of helperFailures.filter(Boolean)) console.error(failure);
  const masks = entries.some((entry) => entry.analysis) ? personMasks(renderer, scenes) : {};
  let failed = 0;
  await webgl(entries, scenes, masks, (entry, browser) => {
    const diffs = Array.from({ length: 7 }, (_, phase) => {
      const file = path.join(output, `${entry.kind}-${phase}.rgba`);
      if (!fs.existsSync(file)) return NaN;
      return +compare(
        fs.readFileSync(file),
        Uint8Array.from(browser.outputs?.[phase] ?? []),
      ).toFixed(2);
    });
    const ok = diffs.every((value) => value <= 5) && !browser.failures.length;
    if (!ok) failed++;
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${entry.kind} native-vs-webgl mean RGB diff per phase: ${diffs.join(', ')} ${browser.failures.join('; ')}`,
    );
  });
  console.log(
    `${entries.length - failed}/${entries.length} native comparisons within limit. Work: ${work}`,
  );
  if (failed) process.exitCode = 1;
}

await main();
