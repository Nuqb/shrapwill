import { chromium, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { debugUrl, qaDir } from './test-support/paths.mjs';
import { videoEffects } from '../src/features/library/videoEffects.ts';

const fixture = JSON.parse(await fs.readFile(path.join(qaDir, 'Validation.cutline'), 'utf8'));
const track = fixture.tracks.find((t) => t.kind === 'video' && t.clips.some((c) => c.mediaId));
const base = track.clips.find((c) => c.mediaId);
track.clips = ['Letterbox Bars', 'Motion Fast Zoom', 'Flash Lamp'].map((name, i) => {
  const effect = videoEffects.find((p) => p.name === name);
  if (!effect?.originalEffect) throw Error('Missing fixture ' + name);
  return {
    ...base,
    id: 'motion-qa-' + i,
    start: i * 60,
    duration: 60,
    props: { ...base.props, ...effect, ...(i === 0 ? { effectRange: [0, 25] } : {}) },
  };
});
fixture.tracks = [track];
const folder = await fs.mkdtemp(path.join(qaDir, 'effect-controls-'));
const file = path.join(folder, 'Effect motion.cutline');
await fs.writeFile(file, JSON.stringify(fixture));
const browser = await chromium.connectOverCDP(debugUrl());
async function expectUnderPreset(popup) {
  await expect(popup).toBeVisible();
  await expect
    .poll(() =>
      popup.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const button = node.parentElement
          .querySelector('.slide-preset-trigger')
          .getBoundingClientRect();
        const panel = node.closest('.inspector-scroll').getBoundingClientRect();
        return {
          gap: Math.round(box.top - button.bottom),
          aligned: Math.abs(box.right - button.right) < 2,
          contained:
            box.left >= panel.left && box.right <= panel.right && box.bottom <= panel.bottom + 1,
        };
      }),
    )
    .toEqual({ gap: 4, aligned: true, contained: true });
}
try {
  const page = browser.contexts()[0].pages()[0];
  const call = (name, args = {}) =>
    page.evaluate(({ name, args }) => window.__TAURI_INTERNALS__.invoke(name, args), {
      name,
      args,
    });
  await call('open_project', { path: file });
  if (await page.locator('.launcher').count())
    await page.getByRole('button', { name: 'Back to editor', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Letterbox Bars', exact: true }).click();
  const barHeight = () =>
    page.getByTestId('preview-canvas').evaluate((canvas) => {
      const gl = canvas.getContext('webgl2');
      const pixels = new Uint8Array(canvas.height * 4);
      gl.readPixels(
        Math.floor(canvas.width / 2),
        0,
        1,
        canvas.height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixels,
      );
      return pixels.findIndex((v, i) => i % 4 === 0 && v > 120) / (4 * canvas.height);
    });
  await expect.poll(barHeight).toBeCloseTo(0.128, 2);
  const height = page.getByRole('spinbutton', { name: 'Bar height value' });
  await height.fill('25');
  await height.press('Enter');
  await expect.poll(barHeight).toBeCloseTo(0.25, 2);
  const animate = page.getByRole('switch', { name: 'Animate in', exact: true });
  const animateOut = page.getByRole('switch', { name: 'Animate out', exact: true });
  const animation = page.locator('details.inspector-section').filter({
    has: page.locator(':scope > summary', { hasText: /^Animation$/ }),
  });
  await expect(animation).toHaveCount(0);
  await expect(animateOut).toBeVisible();
  const duration = page.getByRole('spinbutton', { name: 'Slide-in duration value' });
  await expect(duration).toHaveCount(0);
  await animate.check();
  await expect(animation).toBeVisible();
  await expect(animation.getByRole('switch', { name: 'Animate in' })).toHaveCount(0);
  await expect(animation.getByRole('spinbutton', { name: 'Slide-out duration value' })).toHaveCount(
    0,
  );
  await expect(duration).toHaveValue('0.50');
  await expect.poll(barHeight).toBe(0);
  await duration.fill('0.4');
  await duration.press('Enter');
  for (let frame = 0; frame < 6; frame++) await page.keyboard.press('ArrowRight');
  await expect.poll(barHeight).toBeCloseTo(0.125, 2);
  for (let frame = 0; frame < 6; frame++) await page.keyboard.press('ArrowRight');
  await expect.poll(barHeight).toBeCloseTo(0.25, 2);
  await page.keyboard.press('Home');
  await expect.poll(barHeight).toBe(0);
  const introPreset = page.getByRole('button', { name: 'Slide-in preset', exact: true });
  const popup = page.getByRole('dialog', { name: 'Slide-in preset' });
  const inspectorHeight = () => animation.evaluate((node) => node.offsetHeight);
  const heightBeforePopup = await inspectorHeight();
  await introPreset.click();
  await expectUnderPreset(popup);
  await expect(introPreset).toBeFocused();
  await expect(popup.getByRole('button', { name: /favorites/i })).toHaveCount(0);
  await expect(popup.getByRole('button', { name: 'Hold', exact: true })).toBeVisible();
  expect(await inspectorHeight()).toBe(heightBeforePopup);
  expect(
    await popup.evaluate((node) => {
      const b = node.getBoundingClientRect();
      return (
        b.left >= 0 &&
        b.right <= innerWidth &&
        b.top >= 0 &&
        b.bottom <= innerHeight &&
        b.height <= 301
      );
    }),
  ).toBe(true);
  const search = popup.getByRole('textbox', { name: 'Search presets' });
  await page
    .locator('.inspector.panel')
    .screenshot({ path: path.join(folder, 'Letterbox preset picker.png') });
  await page.keyboard.press('Tab');
  await expect(search).toBeFocused();
  await search.fill('hold');
  await expect(popup.getByRole('button')).toHaveCount(1);
  await search.press('Escape');
  await expect(popup).toBeHidden();
  await introPreset.click();
  await expect(search).toHaveValue('');
  await popup.getByRole('button', { name: 'Hold', exact: true }).click();
  await expect(popup).toBeHidden();
  await introPreset.blur();
  for (let frame = 0; frame < 6; frame++) await page.keyboard.press('ArrowRight');
  await expect.poll(barHeight).toBe(0);
  await animate.uncheck();
  await expect(animation).toHaveCount(0);
  await expect.poll(barHeight).toBeCloseTo(0.25, 2);
  const exitDuration = page.getByRole('spinbutton', { name: 'Slide-out duration value' });
  await expect(exitDuration).toHaveCount(0);
  await animateOut.check();
  await expect(exitDuration).toHaveValue('0.50');
  await expect(duration).toHaveCount(0);
  await animate.check();
  await expect(duration).toHaveValue('0.40');
  await expect(exitDuration).toBeVisible();
  await animate.uncheck();
  await exitDuration.fill('0.4');
  await exitDuration.press('Enter');
  const exitPreset = page.getByRole('button', { name: 'Slide-out preset', exact: true });
  await exitPreset.click();
  await expectUnderPreset(page.getByRole('dialog', { name: 'Slide-out preset' }));
  await expect(exitPreset).toBeFocused();
  await page.getByRole('button', { name: 'Bounce', exact: true }).click();
  await exitPreset.blur();
  for (let frame = 6; frame < 18; frame++) await page.keyboard.press('ArrowRight');
  await expect.poll(barHeight).toBeCloseTo(0.25 * (1 - 0.765625), 2);
  for (let frame = 18; frame < 24; frame++) await page.keyboard.press('ArrowRight');
  await expect.poll(barHeight).toBe(0);
  await animateOut.uncheck();
  await expect.poll(barHeight).toBeCloseTo(0.25, 2);
  await page.getByRole('button', { name: 'Edit Motion Fast Zoom', exact: true }).click();
  const fill = page.getByRole('switch', { name: 'Fill edges', exact: true });
  await fill.uncheck();
  const direction = page.getByRole('combobox', { name: /Motion direction/ });
  await direction.selectOption('both');
  await expect
    .poll(async () => (await call('startup')).snapshot.project.tracks[0].clips[1].props)
    .toMatchObject({ transparentEffectEdges: true, effectDirection: 'both' });
  await page.getByRole('button', { name: 'Edit Flash Lamp', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Enable Flash Lamp', exact: true })).toBeVisible();
  await expect(direction).toHaveCount(0);
  await expect(fill).toHaveCount(0);
  console.log(
    'Applied effect controls detect camera movement and omit spatial controls on a color-only animation.',
  );
} finally {
  await browser.close();
}
