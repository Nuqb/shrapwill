import { expect } from '@playwright/test';
import path from 'node:path';

export async function checkPuppetViewport(page, state, output) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const map = page.locator('.puppet-map');
  const dialog = await page.getByRole('dialog').boundingBox();
  expect(dialog).toEqual({ x: 0, y: 0, ...page.viewportSize() });
  const fit = await map.boundingBox();
  const pointer = {
    x: Math.round(fit.x + fit.width * 0.575),
    y: Math.round(fit.y + fit.height * 0.18),
  };
  await page.mouse.move(pointer.x, pointer.y);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -375);
  await expect.poll(async () => (await map.boundingBox()).width / fit.width).toBeCloseTo(32, 2);
  const old = await map.boundingBox();
  await page.mouse.wheel(0, 80);
  await expect.poll(async () => (await map.boundingBox()).width).toBeLessThan(old.width - 1);
  const zoom = await map.boundingBox();
  const source = (rect) => [(pointer.x - rect.x) / rect.width, (pointer.y - rect.y) / rect.height];
  source(old).forEach((v, i) =>
    expect(Math.abs(v - source(zoom)[i]) * (i ? zoom.height : zoom.width)).toBeLessThan(0.6),
  );
  const count = (await state()).pins.length;
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(pointer.x + 70, pointer.y + 30, { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  const panned = await map.boundingBox();
  expect(panned.x - zoom.x).toBeCloseTo(70, 0);
  expect(panned.y - zoom.y).toBeCloseTo(30, 0);
  expect((await state()).pins.length).toBe(count);
  await page.mouse.click(pointer.x, pointer.y);
  const added = (await state()).pins.at(-1);
  const [x, y] = source(panned);
  expect(added.x).toBeCloseTo(x, 4);
  expect(added.y).toBeCloseTo(y, 4);
  const handle = page.locator('.puppet-pin.selected');
  expect((await handle.boundingBox()).width).toBeLessThan(25);
  await handle.press('ArrowRight');
  expect(((await state()).pins.at(-1).x - added.x) * panned.width).toBeCloseTo(1, 2);
  await page.mouse.move(pointer.x + 5, pointer.y + 3);
  await page.mouse.down();
  await page.mouse.move(pointer.x + 22, pointer.y + 13, { steps: 4 });
  await page.mouse.up();
  expect(((await state()).pins.at(-1).x - added.x) * panned.width).toBeCloseTo(18, 1);
  await button('Remove pin').click();
  await button('Animate').click();
  await button('Head nod').click();
  await page.mouse.move(pointer.x - 45, pointer.y - 38);
  await page.mouse.down();
  await page.mouse.move(pointer.x + 45, pointer.y + 38, { steps: 4 });
  await page.mouse.up();
  const region = (await state()).pins.at(-1);
  expect(region.x).toBeCloseTo(x, 4);
  expect(region.local.radius[0] * panned.width).toBeCloseTo(45, 0);
  await button('Remove pin').click();
  await button('Fit').click();
  expect((await map.boundingBox()).width).toBeCloseTo(fit.width, 0);
  // Capture a practical editing scale as well as the deep-zoom measurements.
  await page.mouse.move(pointer.x, pointer.y);
  for (let i = 0; i < 2; i++) await page.mouse.wheel(0, -315);
  await expect.poll(async () => (await map.boundingBox()).width / fit.width).toBeGreaterThan(3);
  await page.getByRole('dialog').screenshot({ path: path.join(output, 'precision.png') });
  await button('Fit').click();
}
