import { expect } from '@playwright/test';

export async function openVisibilityMenu(page) {
  const toolbar = page.getByRole('button', { name: 'Keyframe view', exact: true });
  await toolbar.click();
  const trigger = page.getByRole('button', { name: 'Keyframe visibility', exact: true });
  const menu = page.locator('.keyframe-view-menu .timeline-tool-menu:popover-open').first();
  const source = await toolbar.boundingBox();
  const main = await menu.boundingBox();
  expect(
    Math.min(Math.abs(main.x - source.x), Math.abs(main.x + main.width - source.x - source.width)),
  ).toBeLessThan(2);
  expect(
    Math.min(
      Math.abs(main.y - source.y - source.height),
      Math.abs(source.y - main.y - main.height),
    ),
  ).toBeLessThan(6);
  await expect(page.getByRole('button', { name: 'Always', exact: true })).toHaveCount(0);
  await trigger.click();
  const sub = await page.getByRole('group', { name: 'Keyframe visibility' }).boundingBox();
  const row = await trigger.boundingBox();
  expect(sub.x - main.x - main.width).toBeCloseTo(3, 0);
  expect(sub.y).toBeLessThan(row.y + row.height);
  expect(sub.y + sub.height).toBeGreaterThan(row.y);
}

export async function verifyKeyframeVisibility(page, url) {
  await page.goto(url + 'scripts/timeline-ui.html');
  await page.waitForFunction(() => !!window.timelineFixture, null, { timeout: 90000 });
  await page.evaluate(() => {
    const project = structuredClone(window.timelineFixture.project());
    const first = project.tracks[0].clips[0];
    const keys = [
      { at: 1, value: 0 },
      { at: 2, value: 1 },
    ];
    first.props.keyframes = { opacity: keys };
    project.tracks.find((track) => track.kind === 'audio').clips = [
      {
        ...first,
        id: 'audio-keys',
        props: { ...first.props, keyframes: { gainDb: keys } },
      },
    ];
    window.timelineFixture.replaceProject(project);
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const rows = page.locator('.keyframe-rows');
  const audio = page.locator('[data-clip-id="audio-keys"] .keyframe-markers.audio span');
  const diamonds = page.locator('[data-clip-id="photo"] .keyframe-markers span');
  await button('Keyframe view').click();
  await button('Bars').click();
  await expect(rows).toHaveCount(0);
  await expect(audio).toHaveCount(2);
  await openVisibilityMenu(page);
  await button('Only when selected').click();
  await expect(audio).toHaveCount(0);
  await expect(diamonds).toHaveCount(0);
  await page.locator('[data-clip-id="photo"] .clip-name').click({ position: { x: 20, y: 6 } });
  await expect(diamonds).toHaveCount(2);
  await expect(audio).toHaveCount(0);
  await expect(rows).toHaveCount(1);
  const height = await page.locator('.timeline-content').evaluate((el) => el.offsetHeight);
  await openVisibilityMenu(page);
  await button('Always').click();
  await expect(audio).toHaveCount(2);
  await expect(rows).toHaveCount(1);
  expect(await page.locator('.timeline-content').evaluate((el) => el.offsetHeight)).toBe(height);
  await button('Keyframe view').click();
  await button('Rows for all clips').click();
  await expect(rows).toHaveCount(2);
  await button('Rows for all clips').click();
  await button('Diamonds').click();
  await expect(rows).toHaveCount(0);
}
