import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { qaDir, sourceRoot } from './test-support/paths.mjs';
import { checkPuppetViewport } from './test-support/puppet-viewport.mjs';
import { keyFirstPin, seekPose } from './test-support/puppet-poses.mjs';
import { traceInterviewHead } from './test-support/puppet-cutout.mjs';

const output = path.join(qaDir, 'puppet');
fs.mkdirSync(output, { recursive: true });
const server = await createServer({
  root: sourceRoot,
  cacheDir: path.join(output, 'vite-cache'),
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
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text());
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const state = () => page.evaluate(() => window.inspectorFixture.current().props.puppet);
  async function open(file) {
    await page.unrouteAll();
    if (file)
      await page.route('**/effect-photos/9666a6831c.webp', (r) =>
        r.fulfill({ path: file, contentType: 'image/jpeg' }),
      );
    await page.goto(server.resolvedUrls.local[0] + 'scripts/inspector-ui.html?photo');
    await button('Puppet').click();
    await expect(button('Find pins')).toBeEnabled();
  }
  const pose = process.argv[2],
    hand = process.argv[3];
  await open(pose);
  await page.locator('.inspector').evaluate((el) => (el.style.width = '300px'));
  await button('Find pins').click();
  if (pose) {
    await expect(button('Use pins')).toBeVisible({ timeout: 30000 });
    await button('Use pins').click();
    expect((await state()).pins.length).toBeGreaterThan(1);
    console.log('Body suggestions:', (await state()).pins.map((pin) => pin.label).join(', '));
  } else
    await expect(page.getByRole('status')).toContainText('No confident pins', { timeout: 30000 });
  const map = page.locator('.puppet-map');
  await map.click({ position: { x: 18, y: 18 } });
  const before = await state(),
    index = before.pins.length - 1;
  const handle = page.locator('.puppet-pin').nth(index),
    bounds = await handle.boundingBox();
  const x = bounds.x + bounds.width / 2,
    y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y + 6, { steps: 4 });
  await page.mouse.up();
  expect((await state()).pins[index].x).toBeGreaterThan(before.pins[index].x);
  await button('Remove pin').click();
  if (!(await state()).pins.length) await map.click({ position: { x: 40, y: 40 } });
  await page.locator('.inspector').screenshot({ path: path.join(output, 'inspector.png') });
  await button('Expand pin editor').click();
  await expect(page.getByRole('dialog', { name: 'Puppet editor' })).toBeVisible();
  await checkPuppetViewport(page, state, output);
  await keyFirstPin(page, state);
  const keyed = await state();
  if (keyed.pins.length > 1) await page.locator('.puppet-pin').nth(1).click();
  await button('Bob').click();
  if (keyed.pins.length > 1) expect((await state()).pins[0]).toEqual(keyed.pins[0]);
  await button('Play poses').click();
  await expect
    .poll(() => map.evaluate((el) => el.style.getPropertyValue('--puppet-phase')))
    .not.toBe('');
  await button('Hide pins').click();
  await expect(page.locator('.puppet-pin')).toHaveCount(0);
  const firstPose = await map.screenshot();
  await expect.poll(async () => !(await map.screenshot()).equals(firstPose)).toBe(true);
  await button('Show pins').click();
  await button('Pause poses').click();
  if (pose) {
    await button('Place pins').click();
    await page.getByLabel('Pin detail').selectOption('detailed');
    await button('Find pins').click();
    await expect(button('Replace pins')).toBeVisible({ timeout: 30000 });
    await button('Replace pins').click();
    const cropped = await page.evaluate(async () => {
      const photo = document.querySelector('.puppet-map img');
      const upper = document.createElement('canvas');
      upper.width = photo.naturalWidth;
      upper.height = Math.round(photo.naturalHeight * 0.57);
      upper.getContext('2d').drawImage(photo, 0, 0);
      const image = new Image();
      image.src = upper.toDataURL();
      await image.decode();
      const { detectPins } = await import('/src/features/puppet/detect.ts');
      return detectPins(image, 'body', 'detailed', new AbortController().signal);
    });
    expect(cropped.some((pin) => pin.label.includes('ankle'))).toBe(false);
  }
  await page.getByRole('dialog').screenshot({ path: path.join(output, 'expanded.png') });
  await button('Animate').click();
  const rect = await map.boundingBox();
  const inside = (x, y) => [rect.x + x * rect.width, rect.y + y * rect.height];
  async function drawArea(mode) {
    await button(mode).click();
    await page.mouse.move(...inside(0.43, 0.24));
    await page.mouse.down();
    await page.mouse.move(...inside(0.62, 0.51), { steps: 6 });
    await page.mouse.up();
  }
  const baselineCount = (await state()).pins.length;
  await drawArea('Head nod');
  expect((await state()).pins.at(-1).local.nod).toBe(true);
  const angle = page.getByRole('slider', { name: 'Head rotation', exact: true });
  await expect(angle).toHaveValue('-22');
  await angle.press('End');
  await button('Edit direction').click();
  await page.mouse.click(...inside(0.54, 0.4));
  expect((await state()).pins.at(-1).local.rotation).toBe(35);
  await drawArea('Custom motion');
  await page.mouse.click(...inside(0.55, 0.36));
  const custom = (await state()).pins.at(-1).local;
  expect(custom.offset[0]).toBeGreaterThan(0);
  expect(custom.offset[1]).toBeLessThan(0);
  await drawArea('Redraw area');
  expect((await state()).pins.length).toBe(baselineCount + 2);
  expect((await state()).pins.at(-1).local.nod).toBe(false);
  await button('Edit direction').click();
  await page.mouse.click(...inside(0.5, 0.4));
  expect((await state()).pins.at(-1).local.offset[0]).toBeLessThan(0);
  await button('Custom motion').click();
  await button('Cancel').click();
  expect((await state()).pins.length).toBe(baselineCount + 2);
  await button('Play poses').click();
  await expect
    .poll(() => map.evaluate((el) => el.style.getPropertyValue('--puppet-phase')))
    .not.toBe('');
  await button('Pause poses').click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => window.inspectorFixture.lock(true));
  await expect(button('Place pins')).toBeDisabled();
  if (hand) {
    await open(hand);
    await page.getByLabel('Subject').selectOption('hand');
    await page.getByLabel('Pin detail').selectOption('detailed');
    await button('Find pins').click();
    await expect(button('Use pins')).toBeVisible({ timeout: 30000 });
    await button('Use pins').click();
    expect((await state()).pins.some((p) => p.label === 'Index tip')).toBe(true);
  }
  await page.goto(server.resolvedUrls.local[0] + 'scripts/inspector-ui.html?photo&legacyPuppet');
  await button('Puppet').click();
  expect((await state()).preset).toBe('sway');
  await button('Animate pins independently').click();
  expect((await state()).pins[0]).toMatchObject({ label: 'Head', parent: 1, cycle: 'sway' });
  await page.getByLabel('Selected pin').selectOption('1');
  await button('Bob').click();
  expect((await state()).pins.map((p) => p.cycle)).toEqual(['sway', 'bob']);
  if (process.env.SHRAPWILL_PUPPET_INTERVIEW_CUTOUT === '1') {
    await open(pose);
    await button('Find pins').click();
    await button('Use pins').click({ timeout: 30000 });
    await button('Expand pin editor').click();
    await traceInterviewHead(page);
    await button('Hide pins').click();
    await seekPose(page, 0);
    await expect
      .poll(() => map.evaluate((el) => el.style.getPropertyValue('--puppet-phase')))
      .toBe('0');
    const neutral = await map.screenshot();
    await seekPose(page, 1.5);
    await expect.poll(async () => !(await map.screenshot()).equals(neutral)).toBe(true);
    await button('Show pins').click();
    await page.getByRole('dialog').screenshot({ path: path.join(output, 'cutout-panel.png') });
    await button('Remove outline').click();
    expect((await state()).pins[0].cutout).toBeUndefined();
    expect((await state()).pins[0].cycle).toBeUndefined();
  }
  expect(errors).toEqual([]);
  console.log('Puppet interaction checks passed.');
} finally {
  await browser?.close();
  await server.close();
}
