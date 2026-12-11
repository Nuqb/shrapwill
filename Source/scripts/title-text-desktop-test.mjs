import { chromium, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { qaDir, debugUrl } from './test-support/paths.mjs';

const browser = await chromium.connectOverCDP(debugUrl());
try {
  await testTitleEditor();
} finally {
  await browser.close();
}

async function testTitleEditor() {
  const page = browser.contexts()[0].pages()[0];
  const call = (cmd, args = {}) =>
    page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args });
  const snapshot = () => call('editor_snapshot');
  const directory = await fs.mkdtemp(path.join(qaDir, 'title-text-'));
  const file = path.join(directory, 'Words.cutline');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  const project = (await snapshot()).project;
  const track = project.tracks.find((item) => item.kind === 'video');
  const speaker = { id: 'speaker', name: 'Speaker' };
  const template = {
    version: 1,
    canvas: { width: 640, height: 360, fps: 30 },
    duration: 3,
    slots: [{ id: 'headline', label: 'Headline', text: 'Layer text' }],
    layers: [
      {
        kind: 'text',
        slot: 'headline',
        start: 0,
        end: 3,
        runs: [{ text: 'Layer text', fontFamily: 'Segoe UI', fontSize: 48, color: '#ffffff' }],
      },
    ],
  };
  const makeClip = (id, start, text, extra = {}) => ({
    id,
    start,
    name: text,
    duration: 90,
    sourceIn: 0,
    audioEnabled: false,
    props: {},
    title: { text, color: '#ffffff', fontSize: 48, style: 'plain', ...extra },
  });
  track.clips = [
    makeClip('heading', 0, 'First title', {
      format: { outline: { enabled: true, width: 1, color: '#ff0000' } },
    }),
    makeClip('speech', 90, 'Caption words', { caption: speaker }),
    makeClip('layer', 180, 'Layer text', { template }),
  ];
  await fs.writeFile(file, JSON.stringify(project));
  await call('open_project', { path: file });
  const select = (id) => page.locator(`[data-clip-id="${id}"]`).click();
  if (process.argv.includes('--layout')) {
    await select('heading');
    await verifyLayoutOptions(page, snapshot);
    console.log('PASS: title layout spacing, alignment and reset');
    return;
  }
  const text = page.getByRole('textbox', { name: 'Title text', exact: true });
  const words = (project) =>
    project.tracks.flatMap((track) => track.clips.map((c) => c.title.text));
  const quickEditor = page.getByRole('dialog', { name: 'Edit title text' });
  const quickText = quickEditor.getByRole('textbox');
  await expect(page.locator('.inspector')).toHaveCount(0);
  const picture = page.getByTestId('player-selection-frame');
  await expect(picture).toBeVisible();
  const center = await page.waitForFunction(() => {
    const canvas = document.querySelector('[data-testid="preview-canvas"]');
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
    const { width, height } = canvas;
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let x = 0,
      y = 0,
      count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 160) continue;
      x += (i / 4) % width;
      y += Math.floor(i / 4 / width);
      count++;
    }
    return count > 0 && { x: x / count / width, y: 1 - y / count / height };
  });
  const point = await center.jsonValue();
  const bounds = await picture.boundingBox();
  await page.mouse.dblclick(bounds.x + bounds.width * point.x, bounds.y + bounds.height * point.y);
  await expect(quickText).toHaveValue('First title');
  await quickText.fill('Discard');
  await quickText.press('Escape');
  await expect(quickEditor).toHaveCount(0);
  expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  expect(words((await snapshot()).project)[0]).toBe('First title');
  await page.locator('[data-clip-id="heading"]').dblclick();
  await expect(quickText).toBeFocused();
  await quickText.fill('Quick edit');
  await quickEditor.getByRole('button', { name: 'Apply' }).click();
  await expect.poll(async () => words((await snapshot()).project)[0]).toBe('Quick edit');
  await call('history', { direction: 'undo' });
  await expect(text).toHaveValue('First title');
  await page.locator('[data-clip-id="layer"]').dblclick();
  await quickEditor.getByRole('textbox', { name: 'Headline' }).fill('New headline');
  await quickText.press('Control+Enter');
  await expect.poll(async () => words((await snapshot()).project)[2]).toBe('New headline');
  await call('history', { direction: 'undo' });
  await call('edit', { operation: { type: 'set_track', id: track.id, locked: true } });
  await page.locator('[data-clip-id="heading"]').dblclick();
  await expect(quickEditor).toHaveCount(0);
  await call('history', { direction: 'undo' });
  await select('heading');
  await verifyTransformKeyframe(page, snapshot);
  await verifyLayoutOptions(page, snapshot);
  await verifyLiveOutline(page, snapshot, () => call('history', { direction: 'undo' }));
  await text.press('End');
  await text.pressSequentially(' revised');
  await expect(text).toHaveValue('First title revised');
  await select('speech');
  await expect.poll(async () => words((await snapshot()).project)[0]).toBe('First title revised');
  await expect(text).toHaveValue('Caption words');
  await text.press('End');
  for (let i = 0; i < ' words'.length; i++) await text.press('Backspace');
  await expect(text).toHaveValue('Caption');
  await text.press('Control+s');
  const saved = async () => JSON.parse(await fs.readFile(file, 'utf8'));
  await expect.poll(async () => words(await saved())[1]).toBe('Caption');
  await select('layer');
  const slot = page.getByRole('textbox', { name: 'Headline' });
  await slot.fill('Edited layer');
  await select('heading');
  await expect(text).toHaveValue('First title revised');
  await page.getByRole('button', { name: 'Titles', exact: true }).first().click();
  await page.getByRole('button', { name: 'Auto Captions', exact: true }).click();
  const transcript = page.getByRole('textbox', { name: 'Caption text', exact: true });
  await transcript.fill('Transcript correction');
  await transcript.press('Control+s');
  const expected = ['First title revised', 'Transcript correction', 'Edited layer'];
  await expect.poll(async () => words(await saved())).toEqual(expected);
  await call('history', { direction: 'undo' });
  expect(words((await snapshot()).project)[1]).toBe('Caption');
  const reopened = await call('open_project', { path: file });
  expect(words(reopened.project)).toEqual(expected);
  const clips = reopened.project.tracks.find((t) => t.id === track.id).clips;
  expect(clips[1].title.caption).toEqual(speaker);
  expect(clips[2].title.template.slots[0].text).toBe('Edited layer');
  await select('heading');
  await text.fill('Last edit before closing');
  await call('plugin:event|emit', { event: 'close-requested', payload: null });
  const prompt = page.getByRole('alertdialog');
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect.poll(async () => words(await saved())[0]).toBe('Last edit before closing');
  console.log(
    'PASS: title, caption, transcript and template text survive selection, save and reopen',
  );
}

async function verifyLayoutOptions(page, snapshot) {
  const format = async () =>
    (await snapshot()).project.tracks
      .flatMap((track) => track.clips)
      .find((clip) => clip.id === 'heading').title.format;
  const letters = page.getByRole('spinbutton', { name: 'Letter Spacing' });
  const height = page.getByRole('spinbutton', { name: 'Line Height' });
  await expect(letters).toHaveValue('0');
  await expect(height).toHaveValue('0');
  await letters.fill('3');
  await letters.press('Enter');
  await expect.poll(format).toMatchObject({ letterSpacing: 3 });
  await height.fill('20');
  await height.press('Enter');
  await expect.poll(format).toMatchObject({ lineSpacing: 1.4 });
  const alignment = page.getByRole('group', { name: 'Alignment', exact: true });
  await expect(alignment.getByRole('button')).toHaveCount(9);
  await alignment.getByRole('button', { name: 'bottom right' }).click();
  await expect.poll(format).toMatchObject({ align: 'right', verticalAnchor: 'bottom' });
  await page.getByRole('button', { name: 'Reset Layout Option' }).click();
  await expect(letters).toHaveValue('0');
  await expect(height).toHaveValue('0');
  await expect(alignment.locator('[aria-pressed="true"]')).toHaveCount(0);
}

async function verifyTransformKeyframe(page, snapshot) {
  const inspector = page.locator('.inspector');
  const button = (name) => inspector.getByRole('button', { name, exact: true });
  const keys = async () => {
    const { project } = await snapshot();
    const clip = project.tracks.flatMap((track) => track.clips).find((c) => c.id === 'heading');
    return Object.entries(clip.props.keyframes ?? {})
      .filter(([, points]) => points.length)
      .map(([property]) => property)
      .sort();
  };
  await button('Video').click();
  await button('Add Transform keyframe').click();
  await expect.poll(keys).toEqual(['rotation', 'scale', 'scaleY', 'x', 'y']);
  await button('Remove Transform keyframe').click();
  await expect.poll(keys).toEqual([]);
  await button('Titles').click();
}

async function verifyLiveOutline(page, snapshot, undo) {
  const toggle = page.getByRole('switch', { name: 'Enable Outline' });
  const outline = async () =>
    (await snapshot()).project.tracks
      .flatMap((track) => track.clips)
      .find((clip) => clip.id === 'heading').title.format.outline;
  const width = async () => (await outline()).width;
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect.poll(async () => (await outline()).enabled).toBe(false);
  await expect(toggle.locator('../..')).not.toHaveAttribute('open');
  await toggle.press('Enter');
  await expect(toggle).toBeChecked();
  await expect.poll(async () => (await outline()).enabled).toBe(true);
  await toggle.locator('..').getByText('Outline', { exact: true }).click();
  const slider = page.getByRole('slider', { name: 'Thickness', exact: true });
  await slider.scrollIntoViewIfNeeded();
  const redPixels = () =>
    page.getByTestId('preview-canvas').evaluate((canvas) => {
      const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
      const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i] > 80 && pixels[i] > pixels[i + 1] * 2) count++;
      return count;
    });
  await expect.poll(redPixels).toBeGreaterThan(0);
  const initial = await redPixels();
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + 5, box.y + box.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height / 2, { steps: 6 });
    await expect.poll(redPixels).toBeGreaterThan(initial + 50);
    expect(await width()).toBe(1);
    const middle = await redPixels();
    await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2, { steps: 6 });
    await expect.poll(redPixels).toBeGreaterThan(middle + 50);
  } finally {
    await page.mouse.up();
  }
  await expect(page.locator('.player-layer-outline')).toHaveCount(0);
  await expect.poll(width).toBeGreaterThan(30);
  await undo();
  await expect.poll(width).toBe(1);
}
