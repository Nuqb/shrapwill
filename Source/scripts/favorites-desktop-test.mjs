import { chromium, expect } from '@playwright/test';
import { debugUrl } from './test-support/paths.mjs';

const browser = await chromium.connectOverCDP(debugUrl());
try {
  const page = browser.contexts()[0].pages()[0];
  const library = page.locator('.library');
  const favorites = library.getByRole('button', { name: 'Favorites', exact: true });
  const tabs = library.locator('.library-tabs');
  const revision = () =>
    page.evaluate(
      async () => (await window.__TAURI_INTERNALS__.invoke('startup')).snapshot.revision,
    );
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  const before = await revision();
  for (const tab of [
    'Audio',
    'Titles',
    'Transitions',
    'Filters',
    'Effects',
    'Stickers',
    'Templates',
  ]) {
    await tabs.getByRole('button', { name: tab, exact: true }).click();
    const card = library.locator('.favorite-card').first();
    await card.hover({ timeout: 30000 });
    const heart = card.locator('.favorite-heart');
    await expect(heart).toHaveCSS('opacity', '1');
    await heart.click();
    const saved = await heart.getAttribute('aria-label');
    await favorites.click();
    await expect(library.locator('.favorite-card')).toHaveCount(1);
    await expect(heart).toHaveAttribute('aria-label', saved);
    await heart.focus();
    await heart.press('Enter');
    await expect(library.locator('.favorite-card')).toHaveCount(0);
    console.log('Verified ' + tab);
  }
  expect(await revision()).toBe(before);
  await tabs.getByRole('button', { name: 'Titles', exact: true }).click();
  await library.getByPlaceholder('Search presets').fill('Neon');
  await library.locator('.title-preset.neon').dblclick();
  await page.locator('[data-clip-id]').first().click();
  await page.locator('.inspector-tabs').getByRole('button', { name: 'Animation' }).click();
  const animations = page.getByRole('radiogroup', { name: 'In animations' });
  const beforeSavingMotion = await revision();
  const first = animations.locator('.favorite-card').first();
  await first.hover();
  await first.locator('.favorite-heart').click();
  await page
    .getByRole('navigation', { name: 'Text animation categories' })
    .getByRole('button', { name: 'Favorites', exact: true })
    .click();
  await expect(animations.locator('.favorite-card')).toHaveCount(1);
  expect(await revision()).toBe(beforeSavingMotion);
  console.log('Verified timeline inspector');
} finally {
  await browser.close();
}
