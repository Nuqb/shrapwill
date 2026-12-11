import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { qaDir, sourceRoot } from './test-support/paths.mjs';
const directory = path.join(qaDir, 'color-picker');
fs.mkdirSync(directory, { recursive: true });
const server = await createServer({
  root: sourceRoot,
  cacheDir: path.join(directory, 'vite-cache'),
  server: {
    host: '127.0.0.1',
    port: 0,
    strictPort: false,
    hmr: false,
    watch: { ignored: ['**/*'] },
  },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 820, height: 768 } });
  page.setDefaultTimeout(15000);
  await page.goto(server.resolvedUrls.local[0] + 'scripts/inspector-ui.html?title');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const trigger = page
    .locator('.title-text-panel')
    .getByRole('button', { name: 'Color', exact: true });
  const panel = page.locator('.cp-popup');
  const current = () => page.evaluate(() => window.inspectorFixture.current().title);
  const revision = () => page.evaluate(() => window.inspectorFixture.revision());
  await trigger.click();
  await button('Presets').click();
  await button('Use #67AFE2').click();
  await page.getByLabel('Opacity percent').fill('65');
  await panel.screenshot({ path: path.join(directory, 'solid.png') });
  await trigger.click();
  expect(await revision()).toBe(1);
  expect((await current()).format.fillOpacity).toBe(0.65);
  expect((await current()).color).toBe('#67afe2');
  await trigger.click();
  await expect(button('Use #67AFE2')).toBeVisible();
  await button('Gradient').click();
  await page.locator('.cp-rail').click({ position: { x: 100, y: 3 } });
  await page.getByLabel('Color value').fill('#F94D83');
  await page.getByLabel('Gradient angle', { exact: true }).fill('34');
  await page.getByRole('slider', { name: 'Gradient angle dial' }).press('ArrowRight');
  await panel.screenshot({ path: path.join(directory, 'gradient.png') });
  await trigger.click();
  expect((await current()).format.fill.stops).toHaveLength(3);
  expect((await current()).format.fill.angle).toBe(35);
  await trigger.click();
  await expect(button('Use #67afe2 → #f94d83 → #000000 at 35°')).toBeVisible();
  await button('Texture').click();
  await button('Pearl satin').click();
  await panel.screenshot({ path: path.join(directory, 'texture.png') });
  await trigger.click();
  expect((await current()).format.fill.image).toMatch(/^data:image\/jpeg;base64,/);
  await trigger.click();
  await panel
    .locator('input[type=file]')
    .setInputFiles(path.join(sourceRoot, 'src/features/colorPicker/prism-foil.jpg'));
  await expect(button('Imported texture')).toHaveAttribute('aria-pressed', 'true');
  await trigger.click();
  const saved = await current();
  await trigger.click();
  await button('Solid color').click();
  await page.keyboard.press('Escape');
  expect(await current()).toEqual(saved);
  expect(await revision()).toBe(4);
  await page.setViewportSize({ width: 300, height: 420 });
  await trigger.click();
  const bounds = await panel.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(420);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.inspectorFixture.lock(true));
  await expect(trigger).toBeDisabled();
  await page.setViewportSize({ width: 820, height: 768 });
  await page.evaluate(() => window.inspectorFixture.lock(false));
  const enableOutline = page.getByRole('switch', { name: 'Enable Outline' });
  const outline = page.locator('details').filter({ has: enableOutline }).last();
  await outline.locator('summary > span').first().click();
  await enableOutline.click();
  const outlineColor = outline.getByRole('button', { name: 'Color', exact: true });
  await outlineColor.click();
  await expect(panel.getByRole('button', { name: 'Gradient', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Texture', exact: true })).toHaveCount(0);
  await panel.getByLabel('Opacity percent').fill('40');
  await outlineColor.click();
  expect((await current()).format.outline.opacity).toBe(0.4);
  console.log(
    'Color picker gestures, history, persistence, cancellation, sizing and locks passed.',
  );
} finally {
  await browser?.close();
  await server.close();
}
