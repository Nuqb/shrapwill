import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';
import { qaDir, sourceRoot } from './test-support/paths.mjs';

const executable = path.resolve(process.argv[2] ?? path.join(sourceRoot, '../App/shrapwill.exe'));
const runs = Number(process.argv[3] ?? 6);
if (!Number.isInteger(runs) || runs < 1) throw Error('Specify a positive number of runs.');
const fixture = path.join(qaDir, 'Validation.cutline');
await fs.access(fixture);
await fs.access(executable);
const folder = await fs.mkdtemp(path.join(qaDir, 'startup-'));
const marker = randomUUID();
await fs.mkdir(path.join(folder, 'data'));

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve),
  );
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function connect(port) {
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (
      await fetch(url + '/json/list')
        .then((r) => r.json())
        .then((tabs) => tabs.some((tab) => tab.url.includes('tauri.localhost')))
        .catch(() => false)
    )
      return chromium.connectOverCDP(url, { timeout: 120000 });
    await sleep(20);
  }
  throw Error('Timed out waiting for the isolated WebView2.');
}

async function firstPicture(page) {
  await page.getByTitle('Shrapwill home', { exact: true }).click();
  await page.getByText(marker, { exact: true }).click();
  await page.locator('.timeline-clip').first().waitFor();
  await page.waitForFunction(
    () => {
      const canvas = document.querySelector('[data-testid="preview-canvas"]');
      const gl = canvas?.getContext('webgl2', {
        alpha: false,
        antialias: false,
        preserveDrawingBuffer: true,
      });
      if (!gl) return false;
      const pixel = new Uint8Array(4);
      gl.readPixels(canvas.width >> 1, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return pixel[0] > 50 && pixel[0] > pixel[1];
    },
    null,
    { timeout: 120000 },
  );
}

async function observeLaunch(page, start) {
  const home = Date.now() - start;
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.locator('.launcher').waitFor({ state: 'detached' });
  await page.locator('[data-testid="preview-canvas"]').waitFor();
  const editor = Date.now() - start;
  const timing = await page.evaluate(() => ({
    navigation: performance.timeOrigin,
    paint: performance.getEntriesByName('first-contentful-paint')[0].startTime,
    entryScriptBytes: performance.getEntriesByName(
      document.querySelector('script[type="module"][src]').src,
    )[0]?.decodedBodySize,
  }));
  await firstPicture(page);
  return {
    entryScriptBytes: timing.entryScriptBytes,
    navigationMs: Math.round(timing.navigation - start),
    firstPaintMs: Math.round(timing.navigation + timing.paint - start),
    homeReadyMs: home,
    editorReadyMs: editor,
    firstPictureMs: Date.now() - start,
  };
}

async function measure() {
  await fs.writeFile(
    path.join(folder, 'data/recent.json'),
    JSON.stringify([{ name: marker, path: fixture }]),
  );
  const port = await freePort();
  const start = Date.now();
  const child = spawn(executable, [], {
    cwd: path.dirname(executable),
    windowsHide: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      CUTLINE_HOME: folder,
      WEBVIEW2_USER_DATA_FOLDER: path.join(folder, 'webview'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  const browser = await connect(port);
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? (await context.waitForEvent('page'));
  await page.waitForURL('**/tauri.localhost/**', { waitUntil: 'commit' });
  await page.waitForFunction(
    (name) => document.querySelector('.recent-list')?.textContent.includes(name),
    marker,
    { timeout: 120000 },
  );
  try {
    return await observeLaunch(page, start);
  } finally {
    // The unique recent-project marker verifies ownership before closing through native IPC.
    await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('close_editor')).catch(() => {});
    await browser.close();
    await sleep(1200);
    if (child.exitCode !== 0) throw Error('Benchmark process did not exit cleanly.');
  }
}

for (let run = 1; run <= runs; run++) {
  console.log(
    JSON.stringify({ run, profile: run === 1 ? 'fresh' : 'reused', ...(await measure()) }),
  );
}
