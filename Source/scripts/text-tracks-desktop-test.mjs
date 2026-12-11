import { chromium, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { qaDir, debugUrl } from './test-support/paths.mjs';

const browser = await chromium.connectOverCDP(debugUrl());
try {
  const page = browser.contexts()[0].pages()[0];
  await page.setViewportSize({ width: 1366, height: 768 });
  const call = (cmd, args = {}) =>
    page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args });
  const snapshot = () => call('editor_snapshot');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const createTrack = async () => {
    await button('Add track menu').click();
    await button('Add text track').click();
  };
  await button('New project').click();
  await button('Create project').click();
  await createTrack();
  await button('Select track Text 1').click();
  const inspector = page.getByRole('complementary', { name: 'Text track defaults' });
  const directory = await fs.mkdtemp(path.join(qaDir, 'text-defaults-'));
  const size = page.getByRole('spinbutton', { name: 'Font size', exact: true });
  const setSize = async (n) => {
    await size.fill(String(n));
    await size.press('Enter');
  };
  const textTrack = async (name) => (await snapshot()).project.tracks.find((t) => t.name === name);
  await expect(inspector).toBeVisible();
  await setSize(16);
  await expect.poll(async () => (await textTrack('Text 1')).textDefault.title.fontSize).toBe(16);
  await expect(inspector.getByRole('textbox', { name: 'Title text' })).toHaveCount(0);
  await expect(button('Add caption at playhead')).toHaveCount(0);
  const settings = inspector.getByRole('tablist', { name: 'Text track settings' });
  await settings.getByRole('tab', { name: 'Video' }).click();
  await inspector.getByRole('button', { name: 'Flip horizontal' }).click();
  await expect
    .poll(async () => (await textTrack('Text 1')).textDefault.picture?.video?.flipHorizontal)
    .toBe(true);
  await settings.getByRole('tab', { name: 'Animation' }).click();
  const entrances = inspector.getByRole('radiogroup', { name: 'In animations' });
  const entrance = entrances
    .getByRole('radio', { disabled: false })
    .filter({ hasNotText: /^None$/ })
    .first();
  if (await entrance.count()) {
    await entrance.click();
    await expect
      .poll(async () => (await textTrack('Text 1')).textDefault.picture?.animation?.inPreset)
      .toBeTruthy();
  }
  await inspector.getByRole('tab', { name: 'Keyframe Presets' }).click();
  await inspector.getByRole('radio', { name: 'Slide Left', exact: true }).click();
  await expect
    .poll(async () => (await textTrack('Text 1')).textDefault.picture?.animation?.keyframe)
    .toBe('local-slide-left');
  const savedAnimation = (await textTrack('Text 1')).textDefault.picture.animation;
  await settings.getByRole('tab', { name: 'Titles' }).click();
  const picker = page.getByRole('dialog', { name: 'Use Custom Title' });
  await button('Use Custom Title').click();
  await expect(picker.getByText(/No saved custom titles yet/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button('Use Custom Title')).toBeFocused();
  const trigger = button('Save as Custom Title');
  const header = inspector.locator('header').first();
  const heading = await header.getByRole('heading', { name: 'Text track defaults' }).boundingBox();
  const saveButton = await header
    .getByRole('button', { name: 'Save as Custom Title' })
    .boundingBox();
  const headerBox = await header.boundingBox();
  expect(
    Math.abs(heading.y + heading.height / 2 - (headerBox.y + headerBox.height / 2)),
  ).toBeLessThan(2);
  expect(headerBox.x + headerBox.width - (saveButton.x + saveButton.width)).toBeLessThan(16);
  await trigger.hover();
  await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Save custom title' });
  await expect(dialog.getByRole('textbox', { name: 'Preset name' })).toBeFocused();
  const bounds = await inspector.boundingBox();
  const sheet = await dialog.boundingBox();
  expect(Math.abs(sheet.x - bounds.x)).toBeLessThan(2);
  expect(Math.abs(sheet.width - bounds.width)).toBeLessThan(2);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog.getByRole('checkbox', { name: /Include current text/ })).not.toBeChecked();
  await page.getByRole('textbox', { name: 'Preset name' }).fill('Dialogue 16');
  await inspector.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(inspector.getByRole('status')).toHaveText('Preset saved.');
  const library = await call('title_library');
  expect(library.presets.find((preset) => preset.name === 'Dialogue 16').value.title.text).toBe(
    'Example text',
  );
  await trigger.click();
  await dialog.getByRole('textbox', { name: 'Preset name' }).fill('Dialogue copy');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await createTrack();
  await button('Select track Text 2').click();
  await button('Use Custom Title').click();
  await picker.getByRole('button', { name: 'Dialogue 16', exact: true }).click();
  await expect(size).toHaveValue('16');
  await button('Change').click();
  await expect(picker.getByRole('button', { name: 'Dialogue 16' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await picker.screenshot({
    path: path.join(directory, 'custom-title-picker.png'),
    animations: 'disabled',
  });
  await picker.getByRole('button', { name: 'Dialogue copy' }).click();
  await expect(inspector.getByText('Dialogue copy', { exact: true })).toBeVisible();
  await inspector.screenshot({
    path: path.join(directory, 'track-defaults.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('t');
  await expect(inspector).toHaveCount(0);
  await expect(size).toHaveValue('16');
  await expect(page.getByRole('textbox', { name: 'Title text' })).toHaveValue('Example text');
  await setSize(20);
  await expect.poll(async () => (await textTrack('Text 2')).clips[0].title.fontSize).toBe(20);
  await button('Select track Text 2').click();
  await expect(size).toHaveValue('16');
  // Place the playhead past the caption before using the Quick Text shortcut.
  const frameWidth = Number(await page.locator('.track-lane').first().getAttribute('data-ppf'));
  const caption = (await textTrack('Text 2')).clips[0];
  expect(caption.props.animation).toEqual(savedAnimation);
  expect(caption.props.video.flipHorizontal).toBe(true);
  await page
    .locator('.ruler')
    .click({ position: { x: 142 + (caption.duration + 5) * frameWidth, y: 12 } });
  await page.keyboard.press('t');
  await expect
    .poll(async () => (await textTrack('Text 2')).clips.map((c) => c.title.fontSize))
    .toEqual([20, 16]);
  const file = path.join(directory, 'Dialogue.cutline');
  await call('save', { path: file });
  await call('open_project', { path: file });
  await button('Select track Text 2').click();
  await expect(size).toHaveValue('16');
  await expect(inspector.getByText('Dialogue copy', { exact: true })).toBeVisible();
  await testDefaultPrompt();
  await button('Select track Text 1').click();
  const lane = page.locator(`[data-track="${(await textTrack('Text 1')).id}"] .track-lane`);
  const laneBox = await lane.boundingBox();
  await page.locator('.ruler').click({ position: { x: 220, y: 12 } });
  await page.keyboard.press('t');
  await expect.poll(async () => (await textTrack('Text 1')).clips.length).toBe(1);
  const title = (await textTrack('Text 1')).clips[0];
  expect(title.start).toBeGreaterThan(0);
  const leftHandle = lane.locator('.trim-handle.left');
  await leftHandle.hover();
  const handle = await leftHandle.boundingBox();
  await page.mouse.down();
  await page.mouse.move(laneBox.x, handle.y + handle.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => (await textTrack('Text 1')).clips[0])
    .toMatchObject({ start: 0, duration: title.start + title.duration, sourceIn: 0 });
  await lane.locator('[data-clip-id="' + title.id + '"]').click();
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await snapshot()).canPaste).toBe(true);
  await button('Add track menu').click();
  await button('Add video track').click();
  await button('Select track Video 2').click();
  await page.keyboard.press('Control+v');
  await expect.poll(async () => (await textTrack('Video 2')).clips.length).toBe(1);
  const pasted = (await textTrack('Video 2')).clips[0];
  expect(pasted.title.text).toEqual(title.title.text);
  expect(pasted.id).not.toBe(title.id);
  expect((await textTrack('Text 1')).clips).toHaveLength(1);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await textTrack('Video 2')).clips.length).toBe(0);
  await lane.locator(`[data-clip-id="${title.id}"]`).click();
  const wording = page.getByRole('textbox', { name: 'Title text' });
  await wording.fill('Welcome back');
  await wording.press('Tab');
  await trigger.click();
  await dialog.getByLabel('Preset name').fill('Dialogue wording');
  await expect(dialog.getByRole('checkbox', { name: /Include current text/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await trigger.click();
  await dialog.getByLabel('Preset name').fill('Dialogue style');
  await dialog.getByRole('checkbox', { name: /Include current text/ }).uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await textTrack('Text 1')).clips[0].title.text).toBe('Welcome back');
  await call('new_project', {
    name: 'Reuse titles',
    width: 640,
    height: 360,
    fps: { num: 30, den: 1 },
  });
  await button('Titles').first().click();
  await button('Custom Titles').click();
  for (const [name, wording] of [
    ['Dialogue wording', 'Welcome back'],
    ['Dialogue style', 'Example text'],
  ]) {
    const card = page
      .locator('.caption-preset-card')
      .filter({ has: page.getByText(name, { exact: true }) });
    await expect(card.locator('.preset-art')).toHaveText(wording);
    const fontSize = await card
      .locator('.preset-art span')
      .evaluate((sample) => parseFloat(getComputedStyle(sample).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(16);
    await expect(card.getByRole('button', { name: 'Insert', exact: true })).toBeHidden();
    const beforePreview = (await snapshot()).revision;
    await card.locator('.preset-art').click();
    await expect(page.locator('.preview-panel .panel-heading')).toContainText('Title preview');
    await expect(page.locator('.player-status')).toContainText(name);
    await expect(page.locator('.play-button svg.lucide-pause')).toBeVisible();
    await page.waitForFunction(
      () => {
        const canvas = document.querySelector('[data-testid="preview-canvas"]');
        const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
        const pixels = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels.some((value, i) => i % 4 !== 3 && value > 100);
      },
      undefined,
      { timeout: 10000 },
    );
    expect((await snapshot()).revision).toBe(beforePreview);
    await card.getByRole('button', { name: `Actions for ${name}` }).click();
    await expect(card.getByRole('button', { name: 'Rename' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Delete' })).toHaveCSS(
      'color',
      'rgb(255, 133, 133)',
    );
    await card.getByRole('button', { name: 'Insert' }).click();
    await expect(page.getByRole('textbox', { name: 'Title text' })).toHaveValue(wording);
    await expect(size).toHaveValue('16');
    const inserted = (await snapshot()).project.tracks
      .flatMap((track) => track.clips)
      .find((clip) => clip.title?.text === wording);
    expect(inserted.props.animation).toEqual(savedAnimation);
    expect(inserted.props.video.flipHorizontal).toBe(true);
  }
  console.log(
    'PASS: text track creation, custom title assignment, caption overrides and saved defaults',
  );

  async function testDefaultPrompt() {
    const prompt = page.getByRole('dialog', { name: 'Apply to existing titles?' });
    const sizes = async () => {
      const track = await textTrack('Text 2');
      return [track.textDefault.title.fontSize, ...track.clips.map((clip) => clip.title.fontSize)];
    };
    const preference = page.getByLabel('When text track defaults change');
    const settings = async () => {
      await page.keyboard.press('Control+,');
      await button('Timeline').click();
    };
    await setSize(23);
    await expect(prompt).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(size).toHaveValue('16');
    await expect.poll(sizes).toEqual([16, 20, 16]);
    await setSize(23);
    await prompt.getByLabel('Don’t ask again').check();
    await prompt.getByRole('button', { name: 'New titles only' }).click();
    await expect.poll(sizes).toEqual([23, 20, 16]);
    await setSize(24);
    await expect.poll(sizes).toEqual([24, 20, 16]);
    await settings();
    await expect(preference).toHaveValue('future');
    await preference.selectOption('ask');
    await button('Close settings').click();
    await setSize(25);
    await prompt.getByLabel('Don’t ask again').check();
    await prompt.getByRole('button', { name: 'Apply to existing' }).click();
    await expect.poll(sizes).toEqual([25, 25, 25]);
    await page.keyboard.press('Control+z');
    await expect.poll(sizes).toEqual([24, 20, 16]);
    await setSize(26);
    await expect.poll(sizes).toEqual([26, 26, 26]);
    await settings();
    await expect(preference).toHaveValue('existing');
    await preference.selectOption('ask');
    await button('Close settings').click();
  }
} catch (error) {
  const page = browser.contexts()[0].pages()[0];
  console.error(await page.locator('body').innerText({ timeout: 5000 }));
  throw error;
} finally {
  await browser.close();
}
