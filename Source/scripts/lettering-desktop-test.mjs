import { chromium, expect } from '@playwright/test';
import { debugUrl } from './test-support/paths.mjs';

const browser = await chromium.connectOverCDP(debugUrl());
try {
  const page = browser.contexts()[0].pages()[0];
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Lettering verification');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await page.getByRole('button', { name: 'Titles', exact: true }).click();
  await page.getByPlaceholder('Search presets').fill('Neon');
  await page.locator('.title-preset.neon').dblclick();
  await page.locator('[data-clip-id]').first().click();
  await page.locator('summary').filter({ hasText: /^Preset$/ }).click();
  const grid = page.getByRole('radiogroup', { name: 'Title style' });
  await expect(grid.getByRole('radio')).toHaveCount(122);
  const names = await grid.getByRole('radio').evaluateAll((cards) => cards.map((c) => c.ariaLabel));
  const compare = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
  expect(names).toEqual([...names].sort(compare));
  const title = () =>
    page.evaluate(async () => {
      const { snapshot } = await window.__TAURI_INTERNALS__.invoke('startup');
      return snapshot.project.tracks.flatMap((track) => track.clips).find((clip) => clip.title)
        .title;
    });
  const before = await title();
  for (const [name, style] of [
    ['Text style 7', 'lettering-text-style-7'],
    ['VHS Title 01', 'lettering-vhs-title-01'],
    ['None', 'plain'],
  ]) {
    await grid.getByRole('radio', { name, exact: true }).click();
    await expect.poll(async () => (await title()).style).toBe(style);
    expect((await title()).text).toBe(before.text);
  }
  console.log('PASS: inspector ordering count, editable style selection and reset');
} finally {
  await browser.close();
}
