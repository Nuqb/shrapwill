import { chromium, expect } from '@playwright/test';
import { debugUrl, qaDir } from './test-support/paths.mjs';
import path from 'node:path';
import shakeNames from '../src/features/library/catalog/shake-effects.json' with { type: 'json' };

const browser = await chromium.connectOverCDP(debugUrl());
try {
  const page = browser.contexts()[0].pages()[0];
  await page.evaluate(
    (file) => window.__TAURI_INTERNALS__.invoke('open_project', { path: file }),
    path.join(qaDir, 'Validation.cutline'),
  );
  await page.getByTitle('Back to editor', { exact: true }).click();
  await expect(page.locator('.launcher-backdrop')).toHaveCount(0);
  await page.getByRole('button', { name: 'Effects', exact: true }).click();
  const categories = page.getByRole('navigation', { name: 'Effects categories' });
  await expect(categories.getByRole('button').first()).toHaveText('All');
  await expect(categories.getByRole('button', { name: 'All', exact: true })).toHaveCount(1);
  const compare = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
  const names = (await categories.getByRole('button').allTextContents()).slice(1);
  expect(names).toEqual([...names].sort(compare));
  const cards = page.locator('.preset-grid strong');
  const assertOrder = async () => {
    await expect(cards.first()).toBeVisible();
    const labels = await cards.allTextContents();
    expect(labels.length).toBeGreaterThan(1);
    expect(labels).toEqual([...labels].sort(compare));
  };
  await assertOrder();
  await categories.getByRole('button', { name: 'Shake', exact: true }).click();
  await assertOrder();
  await expect(cards).toHaveText([...shakeNames].sort(compare));
  // Its full-resolution sequence exceeds the preview's GPU budget if uploaded all at once.
  const glow = page
    .locator('.video-effect-preset')
    .filter({ has: page.getByText('Zoom Energy Glow', { exact: true }) });
  await glow.scrollIntoViewIfNeeded();
  await expect
    .poll(
      () =>
        glow.locator('canvas').evaluate((canvas) => {
          const pixels = canvas
            .getContext('2d')
            .getImageData(0, 0, canvas.width, canvas.height).data;
          return (
            !canvas.dataset.unavailable && pixels.some((value, i) => i % 4 !== 3 && value > 32)
          );
        }),
      { timeout: 30000 },
    )
    .toBe(true);
  await page
    .getByRole('button', { name: 'Add Shake Camera Movement as an effect clip', exact: true })
    .click();
  const hasShakeLayer = () =>
    page.evaluate(async () => {
      const { snapshot } = await window.__TAURI_INTERNALS__.invoke('startup');
      return snapshot.project.tracks.some((track) =>
        track.clips.some(
          (clip) =>
            clip.name === 'Shake Camera Movement' &&
            clip.props.originalEffect.endsWith('_script_3_shake_camera_movement_f452c4b3'),
        ),
      );
    });
  await expect.poll(hasShakeLayer).toBe(true);
  await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('history', { direction: 'undo' }));
  await expect.poll(hasShakeLayer).toBe(false);
  await page.getByPlaceholder('Search presets').fill('no such effect 987654321');
  await expect(page.locator('.preset-empty')).toHaveText(
    'No presets match. Try another search or category.',
  );
  await page.getByPlaceholder('Search presets').fill('');
  await categories.getByRole('button', { name: 'All', exact: true }).click();
  for (const [width, height] of [
    [1366, 768],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: path.join(qaDir, `effect-order-${width}.png`) });
  }
  for (const tab of ['Transitions', 'Filters', 'Titles', 'Templates', 'Stickers']) {
    await page.locator('.library-tabs').getByRole('button', { name: tab, exact: true }).click();
    await expect(cards.first()).toBeVisible();
    const labels = await cards.allTextContents();
    if (tab === 'Filters') expect(labels.shift()).toBe('Original');
    expect(labels.length).toBeGreaterThan(1);
    expect(labels, tab).toEqual([...labels].sort(compare));
  }
  console.log('PASS: natural category and card order across the six creative libraries');
} finally {
  await browser.close();
}
