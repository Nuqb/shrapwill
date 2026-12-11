// Audio tab library: music and sound effects are listed by category from the installed
// content pack, an item appears in each of its categories, and a sound effect can be added.
// Requires the content pack with imported audio (scripts/import-source-motion-media.mjs).
import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { readManifest } from './source-pack/index.mjs';
import { qaDir, debugUrl } from './test-support/paths.mjs';

const browser = await chromium.connectOverCDP(debugUrl());
const page = browser.contexts()[0].pages()[0];
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const call = (cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args });
const clips = async () => (await call('startup')).snapshot.project.tracks.flatMap((t) => t.clips);

await page.getByRole('button', { name: 'New project', exact: true }).click();
await page.getByRole('button', { name: 'Create project', exact: true }).click();
await page.locator('.library-tabs').getByRole('button', { name: 'Audio', exact: true }).click();

const nav = page.getByRole('navigation', { name: 'Audio categories' });
await expect(nav).toBeVisible({ timeout: 20000 });
await expect(page.locator('.library-sidebar')).toBeHidden();
await expect(nav.getByRole('button', { name: 'Your audio', exact: true })).toBeVisible();
await expect(nav.getByRole('button', { name: 'Music', exact: true })).toBeVisible();
const effects = nav.getByRole('button', { name: 'Sound effects', exact: true });
await effects.click();
await expect(effects).toHaveAttribute('aria-expanded', 'true');
const sectionTitle = page.locator('.audio-results .bundled-section-title');
await expect(sectionTitle).toHaveCount(1);
await expect(sectionTitle).toContainText('Sound effects');
const total = Number(await sectionTitle.locator('span').textContent());
expect(total).toBeGreaterThan(100);

const whoosh = nav.getByRole('button', { name: 'Whoosh', exact: true });
await whoosh.click();
await expect(whoosh).toHaveAttribute('aria-pressed', 'true');
const inWhoosh = Number(await sectionTitle.locator('span').textContent());
expect(inWhoosh).toBeGreaterThan(0);
expect(inWhoosh).toBeLessThan(total);
const cards = page.locator('.audio-results .bundled-card');
await expect(cards.first().locator('img')).toBeVisible();
await page.screenshot({ path: path.join(qaDir, 'audio-library-whoosh.png') });

// Items listed under several categories appear in each of them.
const library = readManifest('audio');
const shared = library.entries.find(
  (e) => e.role === 'sound-effect' && e.categories?.includes('Whoosh') && e.categories.length > 1,
);
if (shared) {
  const other = shared.categories.find((c) => c !== 'Whoosh');
  await nav.getByRole('button', { name: other, exact: true }).click();
  const search = page.getByRole('textbox', { name: 'Search media' });
  await search.fill(shared.name);
  await expect(page.locator('.audio-results .media-name', { hasText: shared.name })).toBeVisible();
  await search.fill('');
}

await whoosh.click();
const first = cards.first();
const name = await first.locator('.media-name').textContent();
await first.hover();
await first.getByRole('button', { name: `Add ${name} to timeline` }).click();
await expect.poll(async () => (await clips()).length, { timeout: 20000 }).toBe(1);

// Clicking a sound plays it in the player, like preset previews, without editing the project.
const second = cards.nth(1);
const previewed = await second.locator('.media-name').textContent();
await second.getByRole('button', { name: `Preview ${previewed}` }).click();
const player = page.locator('.preview-panel');
await expect(player.locator('.panel-heading')).toContainText('Sound effect preview');
await expect(player.locator('.audio-source-art')).toContainText(previewed);
await expect(player.locator('.audio-source-cover')).toBeVisible();
const position = page.getByLabel('Source position', { exact: true });
await expect
  .poll(async () => Number(await position.inputValue()), { timeout: 10000 })
  .toBeGreaterThan(0);
await page.screenshot({ path: path.join(qaDir, 'audio-library-preview.png') });
expect((await clips()).length).toBe(1);
await player.getByRole('button', { name: 'Add to timeline', exact: true }).click();
await expect.poll(async () => (await clips()).length, { timeout: 20000 }).toBe(2);
await expect(player.locator('.panel-heading')).not.toContainText('Sound effect preview');

await nav.getByRole('button', { name: 'Your audio', exact: true }).click();
await expect(page.locator('.audio-results .bundled-library')).toHaveCount(0);
expect(errors).toEqual([]);
fs.writeFileSync(
  path.join(qaDir, 'audio-library.json'),
  JSON.stringify({ total, inWhoosh, added: name }, null, 2) + '\n',
);
console.log(`Audio library: ${total} sound effects, ${inWhoosh} in Whoosh; added ${name}.`);
await browser.close();
