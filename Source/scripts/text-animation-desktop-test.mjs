import { chromium, expect } from '@playwright/test';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { qaDir, sourceRoot, debugUrl } from './test-support/paths.mjs';
import { downloads } from './source-resources.mjs';
import { resourceInfo, slug } from './source-motion-media.mjs';
import { readManifest } from './source-pack/store.mjs';

async function checkAnimationShelves(page, manifest) {
  const navigation = page.getByRole('navigation', { name: 'Text animation categories' });
  for (const direction of ['In', 'Out', 'Loop']) {
    await page.getByRole('tab', { name: direction, exact: true }).click();
    await expect(navigation).toHaveCount(1);
    const group = page.getByRole('radiogroup', { name: direction + ' animations' });
    const shelves = new Map();
    for (const preset of manifest.filter(
      (m) => m.scene === 'animation_scene_' + direction.toLowerCase(),
    )) {
      for (const category of preset.categories?.length ? preset.categories : ['Other']) {
        if (!shelves.has(category)) shelves.set(category, []);
        shelves.get(category).push(preset.name);
      }
    }
    for (const [category, names] of shelves) {
      await navigation.getByRole('button', { name: category, exact: true }).click();
      const available = await group
        .getByRole('radio', { disabled: false })
        .evaluateAll((cards) => cards.map((card) => card.getAttribute('aria-label')));
      expect(available.sort(), direction + ' / ' + category).toEqual(['None', ...names].sort());
    }
  }
  await page.getByRole('tab', { name: 'In', exact: true }).click();
}
const browser = await chromium.connectOverCDP(debugUrl());
try {
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(90000);
  await page.getByRole('button', { name: 'New project', exact: true }).waitFor();
  const call = (cmd, args = {}) =>
    page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args });
  const catalog = (await call('content_motions')).filter((item) =>
    item.id.startsWith('motion:text:'),
  );
  const manifest = readManifest('motions').entries.filter((m) => m.id?.startsWith('motion:text:'));
  expect(manifest.length).toBeGreaterThan(0);
  expect(catalog.map((m) => m.id).sort()).toEqual(manifest.map((m) => m.id).sort());
  const source = path.join(downloads, 'resTextAnimation');
  if (existsSync(source)) {
    const scenes = new Map(catalog.map((m) => [m.id, m.scene]));
    for (const folder of readdirSync(source, { withFileTypes: true }).filter((d) =>
      d.isDirectory(),
    )) {
      const directory = path.join(source, folder.name);
      const info = resourceInfo(directory);
      const direction =
        folder.name.match(/_(in|out|loop)_/i)?.[1]?.toLowerCase() ??
        { 2701: 'in', 2702: 'out', 2703: 'loop' }[info.element_sub_type];
      expect(scenes.get('motion:text:' + slug(directory, info)), folder.name).toBe(
        'animation_scene_' + direction,
      );
    }
  }
  expect(
    catalog.filter((item) => item.unavailable).map((item) => [item.name, item.unavailable]),
  ).toEqual([]);
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Title animation verification');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await page.getByRole('button', { name: 'Titles', exact: true }).click();
  await page.getByPlaceholder('Search presets').fill('Neon');
  await page.locator('.title-preset.neon').dblclick();
  await page.locator('[data-clip-id]').first().click();
  await page.locator('.inspector-tabs').getByRole('button', { name: 'Animation' }).click();
  await checkAnimationShelves(page, manifest);
  const cards = page.getByRole('radiogroup', { name: 'In animations' });
  const random = cards.getByRole('radio', { name: 'Random 2', exact: true });
  const snapshot = async () => (await call('startup')).snapshot;
  const clip = async () =>
    (await snapshot()).project.tracks.flatMap((t) => t.clips).find((c) => c.title);
  await page.getByRole('tab', { name: 'Motion Presets', exact: true }).click();
  await page.getByRole('radio', { name: 'Boom', exact: true }).click();
  await expect
    .poll(async () => (await clip()).props.animation?.inPreset)
    .toBe('motion:clip:Motion_In_Boom');
  const footer = page.locator('.animation-duration');
  const initial = await footer.boundingBox();
  expect(initial.height).toBeLessThanOrEqual(40);
  const scroll = page.locator('.animation-browser');
  expect(
    await scroll.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return el.scrollTop;
    }),
  ).toBeGreaterThan(0);
  expect(await footer.boundingBox()).toEqual(initial);
  const value = footer.getByRole('spinbutton');
  await value.fill('0.5');
  await value.press('Enter');
  const { fps } = (await snapshot()).project;
  await expect
    .poll(async () => (await clip()).props.animation.frames)
    .toBe(Math.round((0.5 * fps.num) / fps.den));
  await value.fill('1');
  await value.press('Enter');
  await expect
    .poll(async () => (await clip()).props.animation.frames)
    .toBe(Math.round(fps.num / fps.den));
  await page.getByRole('tab', { name: 'Keyframe Presets', exact: true }).click();
  await page.getByRole('radio', { name: 'Slide Left', exact: true }).click();
  await expect.poll(async () => (await clip()).props.animation.keyframe).toBe('local-slide-left');
  await value.fill('1');
  await value.press('Enter');
  await expect
    .poll(async () => (await clip()).props.animation.keyframeFrames)
    .toBe(Math.round(fps.num / fps.den));
  await page.getByRole('radio', { name: 'No Motion', exact: true }).click();
  await page.getByRole('tab', { name: 'Title Presets', exact: true }).click();
  await expect(random).toBeVisible({ timeout: 60000 });
  const [reset, ...names] = await cards
    .getByRole('radio')
    .evaluateAll((items) => items.map((card) => card.getAttribute('aria-label')));
  expect(reset).toBe('None');
  const compare = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
  expect(names).toEqual([...names].sort(compare));
  const revision = (await snapshot()).revision;
  await random.hover();
  await expect(random.locator('.text-animation-strip,video')).toBeVisible({ timeout: 30000 });
  expect((await snapshot()).revision).toBe(revision);
  await random.click();
  await expect.poll(async () => (await clip()).props.animation?.inPreset).toContain('Random_2');
  await expect(page.locator('.play-button .lucide-pause')).toBeVisible();
  await page.getByRole('tab', { name: 'Out', exact: true }).click();
  const out = page.getByRole('radiogroup', { name: 'Out animations' });
  await out.getByRole('radio', { name: 'Fade1', exact: true }).click();
  try {
    await expect.poll(async () => (await clip()).props.animation?.outPreset).toContain('Fade1');
  } catch (error) {
    console.error(
      'Out selection',
      (await clip()).props.animation,
      await page.locator('[role="alert"],[role="status"],.toast').allTextContents(),
    );
    throw error;
  }
  await page.getByRole('tab', { name: 'Loop', exact: true }).click();
  const loop = page.getByRole('radiogroup', { name: 'Loop animations' });
  await page.getByRole('button', { name: 'VFX', exact: true }).click();
  const blink = loop.getByRole('radio', { name: 'Blinking', exact: true });
  await blink.click();
  try {
    await expect.poll(async () => (await clip()).props.animation?.loopPreset).toContain('Blinking');
  } catch (error) {
    console.error(
      'Loop selection',
      (await clip()).props.animation,
      await blink.evaluate((e) => e.outerHTML.slice(0, 750)),
      await page.locator('[role="alert"],[role="status"]').allTextContents(),
    );
    throw error;
  }
  await page.getByRole('radio', { name: 'None', exact: true }).click();
  await expect.poll(async () => (await clip()).props.animation?.loopPreset ?? '').toBe('');
  expect((await clip()).props.animation.inPreset).toContain('Random_2');
  await page.getByRole('tab', { name: 'In', exact: true }).click();
  await page.getByRole('button', { name: 'Typing', exact: true }).click();
  await cards.getByRole('radio', { name: 'text in Clean Typewriter', exact: true }).click();
  await expect
    .poll(async () => (await clip()).props.animation?.inPreset)
    .toContain('Clean_Typewriter');
  const cursorClip = await clip();
  const cursorFrame = await call('preview_title_frame', {
    request: { clipId: cursorClip.id, frame: 14 },
  });
  const decoder = path.join(sourceRoot, 'src-tauri/binaries/ffmpeg-x86_64-pc-windows-msvc.exe');
  const rgba = execFileSync(
    decoder,
    ['-v', 'error', '-i', cursorFrame, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
    { maxBuffer: 32 * 1024 * 1024 },
  );
  let yellow = 0;
  for (let i = 0; i < rgba.length; i += 4)
    if (rgba[i] > 160 && rgba[i + 1] > 160 && rgba[i + 2] < 80 && rgba[i + 3] > 100) yellow++;
  expect(yellow).toBeGreaterThan(2);
  await page.getByRole('button', { name: 'Particle Light', exact: true }).click();
  await cards.getByRole('radio', { name: 'Blue Flame', exact: true }).click();
  await expect.poll(async () => (await clip()).props.animation?.inPreset).toContain('Blue_Flame');
  await page.getByRole('tab', { name: 'Out', exact: true }).click();
  await out.getByRole('radio', { name: 'Cross zoom', exact: true }).click();
  await expect.poll(async () => (await clip()).props.animation?.outPreset).toContain('Crosszoom');
  await page.evaluate(async () => {
    window.__animationJobs = {};
    const handler = window.__TAURI_INTERNALS__.transformCallback((e) => {
      window.__animationJobs[e.payload.id] = e.payload;
    });
    await window.__TAURI_INTERNALS__.invoke('plugin:event|listen', {
      event: 'job',
      target: { kind: 'Any' },
      handler,
    });
  });
  const file = path.join(mkdtempSync(path.join(qaDir, 'text-animation-export-')), 'title.mp4');
  const job = await call('start_export', {
    path: file,
    settings: { width: 320, height: 180, quality: 'high', encoder: 'software' },
  });
  await page.waitForFunction(
    (id) => window.__animationJobs[id] && window.__animationJobs[id].status !== 'running',
    job,
    { timeout: 180000 },
  );
  const result = await page.evaluate((id) => window.__animationJobs[id], job);
  expect(result.status, JSON.stringify(result)).toBe('complete');
  const ffmpeg = path.join(sourceRoot, 'src-tauri/binaries/ffmpeg-x86_64-pc-windows-msvc.exe');
  const hashes = execFileSync(
    ffmpeg,
    ['-v', 'error', '-i', file, '-map', '0:v', '-f', 'framemd5', '-'],
    { encoding: 'utf8' },
  )
    .split(/\r?\n/)
    .filter((line) => line.startsWith('0,'))
    .map((line) => line.split(',').at(-1).trim());
  const entrance = (await clip()).props.animation.frames;
  expect(new Set(hashes.slice(0, entrance)).size).toBeGreaterThan(3);
  expect(new Set(hashes.slice(-entrance)).size).toBeGreaterThan(3);
  console.log(
    'PASS text animation shelf order, hover, player audition, independent In/Out/Loop selections and animated export',
  );
} finally {
  await browser.close();
}
