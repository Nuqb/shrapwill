import { openVisibilityMenu } from './test-support/keyframe-visibility.mjs';
import { chromium, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { qaDir, debugUrl } from './test-support/paths.mjs';

const project = JSON.parse(await fs.readFile(path.join(qaDir, 'Validation.cutline'), 'utf8'));
const image = project.assets.find((asset) => asset.kind === 'image');
const main = project.tracks.find(
  (track) => track.kind === 'video' && track.clips.some((clip) => clip.mediaId === image.id),
);
const original = main.clips.find((clip) => clip.mediaId === image.id);
main.clips = [900, 1800].map((duration, index) => ({
  ...structuredClone(original),
  id: `timeline-tool-${index}`,
  name: `Photo ${index + 1}`,
  start: index * 900,
  duration,
  sourceIn: 0,
  link: null,
  transition: null,
}));
project.tracks = [main];
project.magneticTimeline = false;
project.autoRipple = false;
project.id = 'timeline-tools-regression';
const fixture = path.join(qaDir, 'Timeline-tools.cutline');
await fs.writeFile(fixture, JSON.stringify(project));
const browser = await chromium.connectOverCDP(debugUrl(), { timeout: 90000 });
const page = browser.contexts()[0].pages()[0];
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const call = (cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args });
const state = async () => (await call('startup')).snapshot;
await page.locator('.launcher').waitFor();
await call('open_project', { path: fixture });
await page.locator('.launcher-top>button').click();
await page.waitForSelector('.timeline-clip');
await openVisibilityMenu(page);
await page.getByRole('button', { name: 'Always', exact: true }).click();
const zoom = page.getByLabel('Timeline zoom', { exact: true });
const checkFit = async () => {
  const host = page.locator('.timeline-scroll');
  await expect
    .poll(() =>
      host.evaluate((el) => {
        const lane = el.querySelector('.track-lane').getBoundingClientRect();
        const end = el
          .querySelector('[data-clip-id="timeline-tool-1"]')
          ?.getBoundingClientRect().right;
        const fraction = (end - lane.left) / (el.getBoundingClientRect().right - lane.left);
        return fraction > 0.9 && fraction <= 1;
      }),
    )
    .toBe(true);
};
await page.locator('#menu-view').click();
await expect(
  page.locator('.dropdown-menu button').filter({ hasText: /settings|magnetic timeline/i }),
).toHaveCount(0);
await page.locator('#menu-file').click();
await page.getByRole('button', { name: 'Project Settings…' }).click();
const formatDialog = page.getByRole('dialog', { name: 'Project Settings' });
await formatDialog.getByLabel('Aspect ratio').selectOption('4:3');
await formatDialog.getByLabel('Resolution').selectOption('720');
await formatDialog.getByLabel('Frame rate').selectOption('24/1');
await formatDialog.getByRole('button', { name: 'Apply' }).click();
await expect(formatDialog).toHaveCount(0);
const formatted = (await state()).project;
assert.deepEqual(
  [formatted.width, formatted.height, formatted.fps.num, formatted.tracks[0].clips[1].start],
  [960, 720, 24, 720],
);
await expect(page.locator('.project-ratio')).toHaveText('4:3');
const formattedPath = path.join(qaDir, 'Timeline-tools-format.cutline');
await call('save', { path: formattedPath });
const savedFormat = JSON.parse(await fs.readFile(formattedPath, 'utf8'));
assert.deepEqual(
  [savedFormat.width, savedFormat.height, savedFormat.fps],
  [960, 720, formatted.fps],
);
await page.locator('#menu-file').click();
await page.getByRole('button', { name: 'Project Settings…' }).click();
await formatDialog.getByLabel('Aspect ratio').selectOption('9:16');
await formatDialog.getByRole('button', { name: 'Cancel' }).click();
assert.equal((await state()).dirty, false);
await call('history', { direction: 'undo' });
await checkFit();
const first = page.locator('[data-clip-id="timeline-tool-0"]');
await first.click({ button: 'right' });
await page.getByRole('menuitem', { name: 'Export selected clip range…' }).click();
await expect(page.locator('.export-summary')).toContainText('00:00:00:00 – 00:00:30:00');
const closeExport = page.getByRole('button', { name: 'Close export dialog' });
await closeExport.click();
const exportRuler = page.locator('.ruler');
const firstBounds = await first.boundingBox();
const rulerBounds = await exportRuler.boundingBox();
await page.mouse.click(firstBounds.x + firstBounds.width / 3, rulerBounds.y + 10, {
  button: 'right',
});
await page.getByRole('menuitem', { name: 'Set export start here' }).click();
await expect(page.locator('.export-range-start')).toBeVisible();
await page.mouse.click(firstBounds.x + (firstBounds.width * 2) / 3, rulerBounds.y + 10, {
  button: 'right',
});
await page.getByRole('menuitem', { name: 'Export from start to here…' }).click();
await expect(page.getByRole('heading', { name: 'Export timeline range' })).toBeVisible();
await closeExport.click();
await page.keyboard.press('Control+e');
await expect(page.getByRole('heading', { name: 'Export your story' })).toBeVisible();
await closeExport.click();
const markerScissors = page.locator('.ruler').getByRole('button', { name: 'Split at playhead' });
await expect(markerScissors).toHaveCount(0);
await page.locator('[data-action="tool_select"]').click();
await page.getByRole('button', { name: /Select All Forward/ }).click();
await expect(markerScissors).toHaveCount(0);
await first.click();
await expect(page.locator('.timeline-clip.selected')).toHaveCount(2);
await first.click();
await expect(page.locator('.timeline-clip.selected')).toHaveCount(1);
await expect(first).toHaveClass(/selected/);
const second = page.locator('[data-clip-id="timeline-tool-1"]');
await second.click({ modifiers: ['Control'] });
await expect(page.locator('.timeline-clip.selected')).toHaveCount(2);
await second.click();
await expect(page.locator('.timeline-clip.selected')).toHaveCount(1);
await expect(second).toHaveClass(/selected/);
await page.keyboard.press('Shift+a');
await first.click();
await expect(page.locator('.timeline-clip.selected')).toHaveCount(1);
await page.keyboard.press('z');
const initialZoom = Number(await zoom.inputValue());
await first.click();
await expect.poll(async () => Number(await zoom.inputValue())).toBeGreaterThan(initialZoom);
await page.keyboard.press('v');
await page.locator('[data-action="zoom_fit"]').click();
await expect(markerScissors).toHaveCount(0);
await page.keyboard.press('t');
await expect(page.locator('.title-clip')).toHaveCount(1);
await page.getByRole('button', { name: 'Quick text options' }).click();
await page.getByRole('button', { name: 'Quick 3D Text' }).click();
await expect(page.locator('.title-clip')).toHaveCount(2);
const quickTitles = (await state()).project.tracks.flatMap((t) => t.clips).filter((c) => c.title);
assert.deepEqual(quickTitles.map((c) => c.title.style).sort(), ['quick-3d', 'quick-text']);
assert.equal(quickTitles[0].start, quickTitles[1].start);
await call('history', { direction: 'undo' });
await call('history', { direction: 'undo' });
await page.getByTitle('Project name and location').click();
const details = page.getByRole('dialog', { name: 'Project details' });
await details.getByLabel('Project name').fill('Edited title');
await details.getByRole('button', { name: 'Apply' }).click();
await expect.poll(async () => (await state()).project.name).toBe('Edited title');
await call('history', { direction: 'undo' });
const destination = path.join(qaDir, 'Timeline-tools-copy.cutline');
await call('save', { name: 'Relocated title', path: destination });
assert.equal((await state()).path, destination);
assert.equal(JSON.parse(await fs.readFile(destination, 'utf8')).name, 'Relocated title');
assert.equal(JSON.parse(await fs.readFile(fixture, 'utf8')).name, project.name);
for (const size of [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]) {
  await page.setViewportSize(size);
  await page.locator('[data-action="zoom_fit"]').click();
  await checkFit();
  await zoom.focus();
  await page.keyboard.press('Home');
  const extent = await page.locator('.timeline-scroll').evaluate((host) => {
    host.scrollLeft = 1e9;
    return { viewport: host.clientWidth, extent: host.scrollWidth, left: host.scrollLeft };
  });
  assert(extent.extent <= extent.viewport + 2, JSON.stringify(extent));
  assert(extent.left <= 2);
  if (size.width === 1920) {
    const last = page.locator('[data-clip-id="timeline-tool-1"]');
    const handle = await last.locator('.trim-handle.right').boundingBox();
    const lane = page.locator('.track-lane').first();
    const pixelsPerFrame = Number(await lane.getAttribute('data-ppf'));
    const frames = (600 * project.fps.num) / project.fps.den;
    const extra = frames - main.clips[1].duration;
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + extra * pixelsPerFrame, y, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(async () => Math.abs((await state()).project.tracks[0].clips[1].duration - frames))
      .toBeLessThanOrEqual(Math.ceil(1 / pixelsPerFrame));
    await call('history', { direction: 'undo' });
  }
  await page.locator('[data-action="zoom_fit"]').click();
  assert.equal(await page.locator('[data-action="magnetic_timeline"]').innerText(), '');
  await page.screenshot({ path: path.join(qaDir, `timeline-tools-${size.width}.png`) });
}
const revision = (await state()).revision;
const box = await first.boundingBox();
await page.mouse.move(box.x + 40, box.y + 35);
await page.mouse.down();
await page.mouse.move(box.x + 85, box.y + 35, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(250);
assert.equal((await state()).revision, revision);
assert.equal((await state()).project.tracks[0].clips[0].start, 0);

const snap = page.locator('[data-action="snapping"]');
if ((await snap.getAttribute('aria-pressed')) !== 'true') await snap.click();
const lane = page.locator('.track-lane').first();
const ppf = Number(await lane.getAttribute('data-ppf'));
const laneBox = await lane.boundingBox();
const ruler = await page.locator('.ruler').boundingBox();
const targetX = laneBox.x + 900 * ppf + 4;
await first.click();
await page.mouse.click(laneBox.x + 450 * ppf, ruler.y + 15);
await expect(page.locator('.ruler')).toBeFocused();
await page.keyboard.press('Shift');
await expect(page.locator('.ruler')).toHaveCSS('outline-style', 'none');
const cutTime = await page.locator('.ruler-corner').innerText();
const line = await page.locator('.playhead').boundingBox();
const markerX = line.x + line.width / 2;
const clipBox = await first.boundingBox();
const clipUnderLine = await page.evaluate(
  ({ x, y }) =>
    document.elementFromPoint(x, y)?.closest('[data-clip-id]')?.getAttribute('data-clip-id'),
  { x: markerX, y: clipBox.y + 10 },
);
assert.equal(clipUnderLine, 'timeline-tool-0');
await page.mouse.move(markerX, clipBox.y + 10);
await page.mouse.down();
await page.mouse.move(markerX + 30, clipBox.y + 10, { steps: 4 });
await expect(page.locator('.playhead')).not.toBeFocused();
await expect(page.locator('.ruler-corner')).toHaveText(cutTime);
await page.keyboard.press('Escape');
await page.mouse.up();
const triangleHandle = page.getByRole('button', { name: 'Timeline playhead' });
await triangleHandle.focus();
await expect(triangleHandle).toBeFocused();
await expect(triangleHandle).toHaveCSS('outline-style', 'none');
const triangle = await triangleHandle.boundingBox();
await page.mouse.move(markerX, triangle.y + 6);
await page.mouse.down();
await page.mouse.move(markerX + 40, triangle.y + 6);
await expect(page.locator('.ruler-corner')).not.toHaveText(cutTime);
await page.mouse.move(markerX, triangle.y + 6);
await page.mouse.up();
await expect(page.locator('.ruler-corner')).toHaveText(cutTime);
await page.locator('[data-action="split"]').click();
await expect.poll(async () => (await state()).project.tracks[0].clips.length).toBe(3);
await expect(page.locator('.ruler-corner')).toHaveText(cutTime);
await call('history', { direction: 'undo' });
await page.mouse.move(targetX, ruler.y + 15);
await page.mouse.down();
await page.mouse.up();
await expect(page.locator('.ruler-corner')).toHaveText('00:00:30:00');
await snap.click();
await page.mouse.click(targetX, ruler.y + 15);
await expect(page.locator('.ruler-corner')).not.toHaveText('00:00:30:00');

await page.locator('[data-action="auto_ripple"]').click();
await expect.poll(async () => (await state()).project.autoRipple).toBe(true);
await page.locator('[data-action="auto_ripple"] .timeline-mode-icon').screenshot({
  path: path.join(qaDir, 'timeline-ripple-on.png'),
  scale: 'css',
});
assert.equal((await state()).project.magneticTimeline, false);
await first.click();
await snap.click();
await page.mouse.click(targetX, ruler.y + 15);
await expect(page.locator('.ruler-corner')).toHaveText('00:00:30:00');
for (let i = 0; i < 7; i++) await page.locator('[data-action="zoom_in"]').click();
const scrollHost = page.locator('.timeline-scroll');
await expect.poll(() => scrollHost.evaluate((host) => host.scrollLeft)).toBeGreaterThan(100);
await page.keyboard.press('Control+x');
await expect(page.locator('.ruler-corner')).toHaveText('00:00:00:00');
await expect.poll(() => scrollHost.evaluate((host) => host.scrollLeft)).toBe(0);
assert.equal((await state()).project.tracks[0].clips[0].start, 0);
await call('history', { direction: 'undo' });
await page.locator('[data-action="zoom_fit"]').click();
await call('edit', {
  operation: { type: 'trim', id: 'timeline-tool-0', edge: 'right', frame: 600 },
});
assert.equal((await state()).project.tracks[0].clips[1].start, 600);
await call('history', { direction: 'undo' });
await page.locator('[data-action="auto_ripple"]').click();

await page.locator('.track-head').first().click({ button: 'right' });
await expect(page.getByRole('menuitem', { name: 'Add Video Track', exact: true })).toBeVisible();
await expect(page.getByRole('menuitem', { name: 'Add Audio Track', exact: true })).toBeVisible();
assert(!(await page.getByRole('menu').innerText()).includes('Undo restores them'));
await page.getByRole('menuitem', { name: 'Add Audio Track', exact: true }).click();
await expect.poll(async () => (await state()).project.tracks.length).toBe(2);
await call('history', { direction: 'undo' });
assert(!(await page.locator('.timeline-footer').innerText()).includes('to play'));
await page.locator('.timeline-footer').evaluate((footer) => {
  const range = document.createRange();
  range.selectNodeContents(footer);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(range);
  window.__copiedTimelineText = false;
  document.addEventListener(
    'copy',
    () => {
      window.__copiedTimelineText = true;
    },
    { once: true },
  );
});
await page.keyboard.press('Control+c');
assert(await page.evaluate(() => window.__copiedTimelineText));
await page.evaluate(() => window.getSelection().removeAllRanges());

await first.click();
await page.getByRole('button', { name: 'Filters', exact: true }).click();
await page
  .locator('.filter-preset')
  .filter({ has: page.locator('strong', { hasText: /^Sepia$/ }) })
  .click();
const divider = page.getByRole('slider', { name: 'Filter comparison divider' });
await expect(divider).toBeVisible();
await expect(page.locator('.play-button svg.lucide-pause')).toBeVisible();
await page.locator('.play-button').click();
const pixels = () =>
  page.getByTestId('preview-canvas').evaluate((canvas) => {
    const gl = canvas.getContext('webgl2');
    const output = [];
    for (const x of [0.2, 0.4, 0.6, 0.8]) {
      const rgba = new Uint8Array(4);
      gl.readPixels(
        Math.floor(canvas.width * x),
        Math.floor(canvas.height * 0.5),
        1,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        rgba,
      );
      output.push(...rgba.slice(0, 3));
    }
    return output;
  });
await divider.focus();
await page.keyboard.press('Home');
await page.waitForTimeout(150);
const unfiltered = await pixels();
await page.keyboard.press('End');
await page.waitForTimeout(150);
const filtered = await pixels();
assert.notDeepEqual(filtered, unfiltered);
assert(Math.max(...filtered) > 25);
assert(Math.max(...unfiltered) > 25);
await page.keyboard.press('ArrowLeft');
await expect(divider).toHaveAttribute('aria-valuenow', '99');
const comparison = await page.locator('.filter-comparison').boundingBox();
const handle = await divider.boundingBox();
await page.mouse.move(handle.x, handle.y + handle.height / 2);
await page.mouse.down();
await page.mouse.move(comparison.x + comparison.width * 0.25, handle.y + handle.height / 2, {
  steps: 8,
});
await page.mouse.up();
await expect(divider).toHaveAttribute('aria-valuenow', '25');
for (const width of [1366, 1920]) {
  await page.setViewportSize({ width, height: width === 1366 ? 768 : 1080 });
  await page.screenshot({ path: path.join(qaDir, `filter-comparison-${width}.png`) });
}
assert.deepEqual(errors, []);
await fs.writeFile(
  path.join(qaDir, 'timeline-tools-results.json'),
  JSON.stringify({ passed: true, filtered, unfiltered }),
);
console.log(
  'PASS: bounded zoom/scroll, independent ripple, overlap rollback, playhead snap, track menus, text copy and filter comparison',
);
await browser.close();
