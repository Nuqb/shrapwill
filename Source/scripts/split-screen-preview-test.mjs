// Checks that the WebGL preview draws split-screen cells where export does
// (crates/core/tests/split_screen_media.rs uses the same layout and pixels).
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { qaDir, sourceRoot } from './test-support/paths.mjs';

const directory = path.join(qaDir, 'split-screen-preview');
fs.mkdirSync(directory, { recursive: true });
const server = await createServer({
  root: sourceRoot,
  cacheDir: path.join(directory, 'vite-cache'),
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: { ignored: ['**/*'] } },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0] + 'scripts/split-screen-preview.html');
  await page.waitForFunction(() => typeof window.pixelAt === 'function');
  const pixel = (frame, x, y) =>
    page.evaluate(([f, px, py]) => window.pixelAt(f, px, py), [frame, x, y]);
  const near = (actual, expected) => actual.every((v, i) => Math.abs(v - expected[i]) <= 24);
  const checks = [
    [3, 60, 90, [255, 0, 0], 'left cell'],
    [3, 260, 90, [0, 0, 0], 'blue has not arrived'],
    [45, 260, 90, [0, 0, 255], 'blue cell'],
    [45, 60, 90, [255, 0, 0], 'left cell remains'],
  ];
  for (const [frame, x, y, expected, label] of checks) {
    const actual = await pixel(frame, x, y);
    assert.ok(near(actual, expected), `${label}: ${actual}`);
  }
  await page.screenshot({ path: path.join(directory, 'split-screen.png') });
  assert.deepEqual(errors, []);
  console.log('Split-screen preview matches the export layout.');
} finally {
  await browser?.close();
  await server.close();
}
