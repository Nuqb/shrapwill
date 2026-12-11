import { chromium, expect } from '@playwright/test';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { qaDir, debugUrl, sourceRoot } from './test-support/paths.mjs';
import { keyFirstPin, seekPose } from './test-support/puppet-poses.mjs';
import { renameWithHistory, traceInterviewHead } from './test-support/puppet-cutout.mjs';

const browser = await chromium.connectOverCDP(debugUrl());
try {
  await mkdir(path.join(qaDir, 'puppet'), { recursive: true });
  const page = browser.contexts()[0].pages()[0];
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text());
  });
  const call = (cmd, args = {}) =>
    page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args });
  const snapshot = async () => (await call('startup')).snapshot;
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('New project').click();
  await button('Create project').click();
  // The default shipped landscape exercises the no-person path. QA can supply a known pose fixture.
  const fixture = process.env.SHRAPWILL_PUPPET_FIXTURE;
  const picture = fixture || path.join(sourceRoot, 'public/effect-photos/9666a6831c.webp');
  await call('import_media', { paths: [picture], quality: 720 });
  await expect.poll(async () => (await snapshot()).project.assets.length).toBe(1);
  const project = (await snapshot()).project,
    track = project.tracks.find((t) => t.kind === 'video');
  await call('edit', {
    operation: { type: 'add_clip', media_id: project.assets[0].id, track_id: track.id, start: 0 },
  });
  const current = async () =>
    (await snapshot()).project.tracks.find((t) => t.id === track.id).clips[0];
  const select = async () => page.locator('[data-clip-id="' + (await current()).id + '"]').click();
  await select();
  await button('Puppet').click();
  const windowFullscreen = () => call('plugin:window|is_fullscreen', { label: 'main' });
  const previousFullscreen = await windowFullscreen();
  const windowSize = () => page.evaluate(() => [window.innerWidth, window.innerHeight]);
  const previousSize = await windowSize();
  await button('Expand pin editor').click();
  await expect.poll(windowFullscreen).toBe(true);
  await expect
    .poll(() =>
      page
        .getByRole('dialog')
        .evaluate(
          (el) => el.clientWidth === window.innerWidth && el.clientHeight === window.innerHeight,
        ),
    )
    .toBe(true);
  if (fixture) await page.getByLabel('Pin detail').selectOption('detailed');
  await button('Find pins').click();
  if (fixture) {
    await expect(button('Use pins')).toBeVisible({ timeout: 30000 });
    await button('Use pins').click();
  } else {
    await expect(page.getByRole('status')).toContainText('No confident pins', { timeout: 30000 });
    await page.locator('.puppet-map').click({ position: { x: 60, y: 40 } });
  }
  const headBox = process.env.SHRAPWILL_PUPPET_HEAD_BOX;
  const cutout = process.env.SHRAPWILL_PUPPET_INTERVIEW_CUTOUT === '1';
  await renameWithHistory(page, async () => (await current()).props.puppet);
  await keyFirstPin(page, async () => (await current()).props.puppet);
  await seekPose(page, 1);
  await page.getByRole('dialog').screenshot({ path: path.join(qaDir, 'puppet', 'keyed-head.png') });
  await seekPose(page, 0);
  if (cutout) {
    await traceInterviewHead(page);
    await seekPose(page, 1.5);
    await page.getByRole('dialog').screenshot({ path: path.join(qaDir, 'puppet', 'cutout.png') });
    await seekPose(page, 0);
  }
  if (headBox) {
    const [x1, y1, x2, y2] = headBox.split(',').map(Number);
    const area = await page.locator('.puppet-map').boundingBox();
    await button('Head nod').click();
    await page.mouse.move(area.x + area.width * x1, area.y + area.height * y1);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * x2, area.y + area.height * y2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await current()).props.puppet.pins.at(-1).local?.nod).toBe(true);
    await expect(button('Redraw area')).toBeVisible();
    await page.mouse.move(
      area.x + (area.width * (x1 + x2)) / 2,
      area.y + (area.height * (y1 + y2)) / 2,
    );
    await page.mouse.wheel(0, -650);
    await expect
      .poll(async () => parseInt(await page.locator('.puppet-navigation output').innerText(), 10))
      .toBeGreaterThan(200);
    const viewport = await page.locator('.puppet-map-frame').boundingBox();
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(viewport.x + viewport.width / 2, viewport.y + viewport.height / 2);
    await page.mouse.up({ button: 'middle' });
    await page
      .getByRole('dialog')
      .screenshot({ path: path.join(qaDir, 'puppet', 'desktop-zoom.png') });
    await button('Fit').click();
    await expect(page.locator('.puppet-navigation output')).toHaveText('100%');
  }
  await button('Play poses').click();
  await expect
    .poll(() =>
      page.locator('.puppet-map').evaluate((el) => el.style.getPropertyValue('--puppet-phase')),
    )
    .not.toBe('');
  await button('Pause poses').click();
  await page.getByRole('dialog').screenshot({ path: path.join(qaDir, 'puppet', 'desktop.png') });
  await button('Close expanded editor').click();
  await expect.poll(windowFullscreen).toBe(previousFullscreen);
  await expect.poll(windowSize).toEqual(previousSize);
  const timeline = page.getByTestId('preview-canvas');
  const restingFrame = await timeline.screenshot();
  await button('Play from clip start').click();
  await expect.poll(async () => !(await timeline.screenshot()).equals(restingFrame)).toBe(true);
  await page.locator('.play-button').click();
  const saved = path.join(
    qaDir,
    'puppet',
    cutout ? 'Cutout nod.cutline' : headBox ? 'Head nod.cutline' : 'Pin keyframes.cutline',
  );
  const rig = (await current()).props.puppet;
  expect(rig.pins.length).toBeGreaterThan(0);
  await call('save', { path: saved });
  await call('history', { direction: 'undo' });
  if (cutout)
    expect((await current()).props.puppet.pins[0].cutout.angle).not.toBe(rig.pins[0].cutout.angle);
  else if (headBox) expect((await current()).props.puppet.pins.length).toBe(rig.pins.length - 1);
  else expect((await current()).props.puppet.pins[0].keys).toBeUndefined();
  await call('open_project', { path: saved });
  expect((await current()).props.puppet).toEqual(rig);
  await page.evaluate(async () => {
    window.puppetJobs = {};
    const api = window.__TAURI_INTERNALS__;
    await api.invoke('plugin:event|listen', {
      event: 'job',
      target: { kind: 'Any' },
      handler: api.transformCallback(({ payload }) => (window.puppetJobs[payload.id] = payload)),
    });
  });
  const fps = project.fps.num / project.fps.den;
  const job = await call('start_export', {
    path: path.join(
      qaDir,
      'puppet',
      cutout ? 'cutout-nod.mp4' : headBox ? 'head-nod.mp4' : 'pin-keyframes.mp4',
    ),
    settings: {
      width: fixture ? 1280 : 640,
      height: fixture ? 720 : 360,
      quality: 'high',
      encoder: 'software',
    },
    frames: [0, Math.min((await current()).duration, Math.round(rig.period * fps))],
  });
  await page.waitForFunction(
    (id) => ['complete', 'failed', 'cancelled'].includes(window.puppetJobs[id]?.status),
    job,
    { timeout: 120000 },
  );
  const result = await page.evaluate((id) => window.puppetJobs[id], job);
  expect(result.status, result.message).toBe('complete');
  console.log('Packaged Puppet detection, preview, save/reopen and Undo passed.');
} finally {
  await browser.close();
}
