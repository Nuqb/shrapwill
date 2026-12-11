import { expect } from '@playwright/test';

export async function seekPose(page, seconds) {
  const time = page.getByLabel('Pose time in seconds');
  await time.fill(String(seconds));
  await time.press('Enter');
  await expect(time).toHaveValue(seconds.toFixed(2));
}
export async function keyFirstPin(page, readRig) {
  const before = await readRig();
  await seekPose(page, 1);
  const handle = page.locator('.puppet-pin').first();
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 18, y + 9, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await readRig()).pins[0].keys?.length).toBe(1);
  const after = await readRig();
  expect(after.pins[0].keys[0].time).toBeCloseTo(1, 2);
  expect(after.pins[0].x).toBe(before.pins[0].x);
  expect(after.pins[0].keys[0].dx).toBeGreaterThan(0);
  expect(after.pins.slice(1)).toEqual(before.pins.slice(1));
  await expect(page.getByRole('button', { name: 'Delete key', exact: true })).toBeVisible();
  await seekPose(page, 0.5);
  const half = await handle.boundingBox();
  expect(half.x - box.x).toBeCloseTo(9, 0);
  await seekPose(page, 0);
}
