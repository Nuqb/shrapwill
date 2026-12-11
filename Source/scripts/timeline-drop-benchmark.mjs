import { chromium, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { qaDir, debugUrl } from './test-support/paths.mjs';
import { importFixtures } from './test-support/import-fixtures.mjs';

const format = process.env.SHRAPWILL_BENCH_FORMAT || 'common';
if (!['common', 'fallback', 'transcode'].includes(format))
  throw Error('Choose common, fallback, or transcode.');
const fixtures = await importFixtures({ includeTranscode: format === 'transcode' });
const file = fixtures[format];
const hash = async () =>
  createHash('sha256')
    .update(await fs.readFile(file))
    .digest('hex');
const original = await hash();
const browser = await chromium.connectOverCDP(debugUrl());
try {
  const page = browser.contexts()[0].pages()[0];
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await page.locator('.track-row.video .track-lane').first().waitFor();
  await page.evaluate(async (file) => {
    const times = {};
    const jobs = {};
    const start = performance.now();
    const elapsed = () => Math.round(performance.now() - start);
    window.dropBench = { times, jobs };
    const handler = window.__TAURI_INTERNALS__.transformCallback(({ payload: job }) => {
      jobs[job.id] = job;
      if (job.kind === 'preview' && job.status === 'complete') times.background = elapsed();
    });
    await window.__TAURI_INTERNALS__.invoke('plugin:event|listen', {
      event: 'job',
      target: { kind: 'Any' },
      handler,
    });
    const assetUpdate = window.__TAURI_INTERNALS__.transformCallback(({ payload }) => {
      const assets =
        payload.delta?.assets.upsert ?? payload.snapshot?.project.assets ?? payload.project?.assets;
      if (assets?.length) times.asset ??= elapsed();
    });
    await window.__TAURI_INTERNALS__.invoke('plugin:event|listen', {
      event: 'editor-changed',
      target: { kind: 'Any' },
      handler: assetUpdate,
    });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.ctrlKey && event.code === 'KeyB') times.splitKey ??= elapsed();
      },
      { capture: true },
    );
    window.addEventListener(
      'pointerup',
      () => {
        times.drop = elapsed();
      },
      { once: true, capture: true },
    );
    function observe() {
      if (document.querySelector('.media-card button.media-image')) times.card ??= elapsed();
      const clips = document.querySelectorAll('.track-row.video .timeline-clip');
      if (clips.length) times.clip ??= elapsed();
      if (clips.length >= 2) times.split ??= elapsed();
      if (times.clip && !times.picture) {
        const canvas = document.querySelector('[data-testid="preview-canvas"]');
        const gl = canvas.getContext('webgl2', {
          alpha: false,
          antialias: false,
          preserveDrawingBuffer: true,
        });
        const pixel = new Uint8Array(4);
        gl.readPixels(
          canvas.width * 0.4,
          canvas.height * 0.4,
          1,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          pixel,
        );
        if (pixel[0] + pixel[1] + pixel[2] > 50) times.picture = elapsed();
      }
      if (!times.split || !times.picture) requestAnimationFrame(observe);
    }
    requestAnimationFrame(observe);
    await window.__TAURI_INTERNALS__.invoke('import_media', { paths: [file], quality: 720 });
  }, file);
  const image = page.getByTitle(`Preview ${path.basename(file)}`, { exact: true });
  await image.waitFor();
  const card = await image.boundingBox();
  const track = page.locator('.track-row.video .track-lane').first();
  const lane = await track.boundingBox();
  await page.mouse.move(card.x + 12, card.y + 12);
  await page.mouse.down();
  await page.mouse.move(lane.x + 1, lane.y + 16, { steps: 5 });
  // Library artwork can resize the panel during the drag. Re-enter the measured
  // lane before releasing if the previous coordinates no longer hit the track.
  if (!(await page.locator('.library-drop-preview').isVisible())) {
    const current = await track.boundingBox();
    await page.mouse.move(current.x + 20, current.y + 16);
    await page.mouse.move(current.x + 1, current.y + 16);
  }
  await expect(page.locator('.library-drop-preview')).toBeVisible();
  await page.mouse.up();
  // Placement selects the new clip after the native edit is acknowledged.
  await page.locator('.track-row.video .timeline-clip.selected').first().waitFor();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() =>
    document.querySelector('.player-status')?.textContent.includes('00:00:00:01'),
  );
  await page.keyboard.press('Control+b');
  await page.waitForFunction(
    () => {
      const { times, jobs } = window.dropBench;
      return (
        times.picture &&
        times.split &&
        times.background &&
        Object.values(jobs).every((j) => j.status !== 'running')
      );
    },
    undefined,
    { timeout: 120000 },
  );
  const result = await page.evaluate(() => {
    const { times, jobs } = window.dropBench;
    return {
      assetPublishedMs: times.asset,
      cardMs: times.card,
      importToDropMs: times.drop,
      dropToClipMs: times.clip - times.drop,
      dropToSplitMs: times.split - times.drop,
      splitKeyToResultMs: times.split - times.splitKey,
      dropToPictureMs: times.picture - times.drop,
      importToBackgroundMs: times.background,
      jobs: Object.values(jobs).map((j) => [j.label, j.status]),
    };
  });
  expect(result.jobs.some(([, status]) => status === 'failed')).toBe(false);
  const project = await page.evaluate(
    async () => (await window.__TAURI_INTERNALS__.invoke('startup')).snapshot.project,
  );
  const [asset] = project.assets;
  const videoClips = project.tracks
    .filter((track) => track.kind === 'video')
    .flatMap((track) => track.clips);
  expect(videoClips.map((clip) => clip.mediaId)).toEqual([asset.id, asset.id]);
  expect(asset.analysis.filmstrip.chunks.length).toBeGreaterThan(0);
  expect(asset.analysis.filmstrip.chunks.every(Boolean)).toBe(true);
  expect(asset.waveform.some((peak) => peak > 0)).toBe(true);
  expect(await hash()).toBe(original);
  console.log(JSON.stringify({ format, ...result }));
  const label = process.env.SHRAPWILL_IMPORT_BENCH_LABEL || 'current';
  await fs.writeFile(
    path.join(qaDir, `drop-benchmark-${label}-${format}.json`),
    JSON.stringify(result, null, 2),
  );
} finally {
  await browser.close();
}
