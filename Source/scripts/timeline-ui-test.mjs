import { verifyKeyframeVisibility } from './test-support/keyframe-visibility.mjs';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { qaDir, sourceRoot } from './test-support/paths.mjs';

const directory = path.join(qaDir, 'timeline-ui');
fs.mkdirSync(directory, { recursive: true });
const server = await createServer({
  root: sourceRoot,
  cacheDir: path.join(directory, 'vite-cache'),
  optimizeDeps: { entries: ['scripts/timeline-ui.html'] },
  server: {
    host: '127.0.0.1',
    port: 0,
    strictPort: false,
    hmr: false,
    watch: { ignored: ['**/*'] },
  },
});

async function verifyRippleMotion(page, reducedMotion) {
  await page.emulateMedia({ reducedMotion });
  const result = await page.evaluate(async () => {
    const fixture = window.timelineFixture;
    const original = fixture.project();
    const waitForCommit = async (project) => {
      const deadline = performance.now() + 3000;
      while (window.timelineFixture.project() !== project) {
        if (performance.now() > deadline) throw Error('Timeline fixture failed to commit edit');
        await new Promise(requestAnimationFrame);
      }
    };
    const track = original.tracks[0];
    const second = document.querySelector('[data-clip-id="second"]');
    const updated = { ...track, clips: [{ ...track.clips[1], start: 0, duration: 1200 }] };
    const edited = { ...original, tracks: [updated, ...original.tracks.slice(1)] };
    fixture.replaceProject(edited);
    await waitForCommit(edited);
    const animations = second.getAnimations();
    const visibleClips = document.querySelectorAll('.track-lane .timeline-clip').length;
    const frames = animations[0]?.effect.getKeyframes();
    await Promise.all(animations.map((animation) => animation.finished));
    const settled =
      second.offsetLeft === 0 && !document.querySelector('.timeline-clip[aria-hidden="true"]');
    fixture.replaceProject(original);
    await waitForCommit(original);
    return { moving: !!frames, visibleClips, settled };
  });
  expect(result).toEqual({
    moving: reducedMotion === 'no-preference',
    visibleClips: 1,
    settled: true,
  });
}

async function verifyBoxSelection(page) {
  const selectedClips = () =>
    page
      .locator('.timeline-clip.selected')
      .evaluateAll((clips) => clips.map((c) => c.dataset.clipId));
  const first = await page.locator('[data-clip-id="photo"]').boundingBox();
  const second = await page.locator('[data-clip-id="second"]').boundingBox();
  const audio = await page.locator('.track-lane').nth(1).boundingBox();
  const fromAudio = audio.y + audio.height / 2;
  await page.mouse.move(second.x + second.width / 2, fromAudio);
  await page.mouse.down();
  await page.mouse.move(second.x + second.width / 2 + 30, second.y + second.height / 2, {
    steps: 6,
  });
  await expect(page.locator('.timeline-marquee')).toBeVisible();
  await page.screenshot({ path: path.join(directory, 'timeline-box-selection.png') });
  await page.mouse.up();
  await expect(page.locator('.timeline-marquee')).toHaveCount(0);
  await expect.poll(selectedClips).toEqual(['second']);
  await page.keyboard.down('Control');
  await page.mouse.move(first.x + 10, fromAudio);
  await page.mouse.down();
  await page.mouse.move(first.x + 40, first.y + first.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect.poll(selectedClips).toEqual(['photo', 'second']);
  await page.mouse.move(first.x + 10, fromAudio);
  await page.mouse.down();
  await page.mouse.move(first.x + 40, first.y + first.height / 2, { steps: 6 });
  await expect.poll(selectedClips).toEqual(['photo']);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect.poll(selectedClips).toEqual(['photo', 'second']);
  await page.mouse.click(second.x + second.width / 2, fromAudio);
  await expect(page.locator('.track-row.selected-track')).toHaveCount(1);
}

async function verifyAppliedEffectLayout(inspector) {
  const shell = inspector.locator('xpath=ancestor::main[1]');
  const original = await shell.evaluate((el) => el.style.gridTemplateColumns);
  try {
    for (const width of [320, 570]) {
      await shell.evaluate((el, w) => {
        el.style.gridTemplateColumns = `minmax(0, 1fr) ${w}px`;
      }, width);
      const tabs = inspector.getByRole('tablist', { name: 'Effect settings' });
      const [bar, basic, mask, title, remove] = await Promise.all([
        tabs.boundingBox(),
        tabs.getByRole('tab', { name: 'Basic' }).boundingBox(),
        tabs.getByRole('tab', { name: 'Mask' }).boundingBox(),
        inspector.locator('summary').getByText('Mild Shake', { exact: true }).boundingBox(),
        inspector.locator('summary').getByRole('button', { name: 'Remove effect' }).boundingBox(),
      ]);
      expect(Math.abs(basic.width - mask.width)).toBeLessThan(1);
      expect(bar.width - basic.width - mask.width).toBeLessThan(6);
      expect(Math.abs(title.y + title.height / 2 - remove.y - remove.height / 2)).toBeLessThan(2);
      const right = bar.x + bar.width;
      expect(Math.abs(remove.x + remove.width - right)).toBeLessThan(2);
      for (const name of ['RGB Separate', 'Motion Blur', 'Fill edges']) {
        const toggle = inspector.getByRole('switch', { name, exact: true });
        const box = await toggle.boundingBox();
        const label = await toggle.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el.labels[0].firstChild);
          const rect = range.getBoundingClientRect();
          return rect.y + rect.height / 2;
        });
        expect(Math.abs(box.y + box.height / 2 - label)).toBeLessThan(2);
        expect(Math.abs(box.x + box.width - right)).toBeLessThan(2);
      }
    }
    const remove = inspector.getByRole('button', { name: 'Remove effect', exact: true });
    const icon = remove.locator('svg');
    await expect(icon).toBeVisible();
    await remove.press('Tab');
    await inspector.page().keyboard.press('Shift+Tab');
    await expect(remove).toBeFocused();
    await expect(icon).toHaveCSS('color', 'rgb(255, 115, 115)');
    await remove.press('Tab');
    await expect(icon).not.toHaveCSS('color', 'rgb(255, 115, 115)');
    await remove.hover();
    await expect(icon).toHaveCSS('color', 'rgb(255, 115, 115)');
    await inspector
      .locator('.inspector-section')
      .screenshot({ path: path.join(directory, 'applied-effect-inspector.png') });
  } finally {
    await shell.evaluate((el, columns) => {
      el.style.gridTemplateColumns = columns;
    }, original);
  }
}

async function verifyMovingOutline(page) {
  await page.goto(server.resolvedUrls.local[0] + 'scripts/timeline-ui.html?transform');
  await page.evaluate(() => {
    const fixture = window.timelineFixture,
      project = fixture.project();
    const track = project.tracks[0],
      clip = track.clips[0];
    fixture.replaceProject({
      ...project,
      tracks: [
        {
          ...track,
          clips: [
            {
              ...clip,
              props: { ...clip.props, scale: 0.5, originalEffect: 'fx_mild_shake_bab9cb7f' },
            },
          ],
        },
        ...project.tracks.slice(1),
      ],
    });
    fixture.seek(30);
  });
  await page.getByRole('button', { name: 'Edit Mild Shake' }).click();
  await expect(
    page.locator('.inspector-tabs').getByRole('button', { name: 'Effects', exact: true }),
  ).toHaveClass(/active/);
  const inspector = page.locator('.inspector');
  await verifyAppliedEffectLayout(inspector);
  for (const [name, value] of [
    ['Speed', '33'],
    ['Strength', '10'],
    ['Gradual', '100'],
  ]) {
    await expect(inspector.getByRole('slider', { name, exact: true })).toHaveValue(value);
    await expect(
      inspector.getByRole('button', { name: 'Add ' + name + ' keyframe' }),
    ).toBeVisible();
  }
  await expect(inspector.getByLabel('Effect style')).toHaveCount(0);
  await inspector.getByRole('tab', { name: 'Mask', exact: true }).click();
  await inspector.getByLabel('Mask shape').selectOption('ellipse');
  await expect
    .poll(() =>
      page.evaluate(
        () => window.timelineFixture.project().tracks[0].clips[0].props.effectMask?.shape,
      ),
    )
    .toBe('ellipse');
  await inspector.getByLabel('Mask shape').selectOption('');
  await inspector.getByRole('tab', { name: 'Basic', exact: true }).click();
  const fill = page.getByRole('switch', { name: 'Fill edges' });
  await expect(fill).toBeChecked();
  const bounds = () =>
    page.getByTestId('preview-canvas').evaluate((canvas) => {
      const gl = canvas.getContext('webgl2'),
        row = new Uint8Array(canvas.width * 4);
      gl.readPixels(
        0,
        Math.floor(canvas.height / 2),
        canvas.width,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        row,
      );
      const visible = [];
      for (let x = 0; x < canvas.width; x++)
        if (Math.max(...row.slice(x * 4, x * 4 + 3)) > 10) visible.push(x);
      return [visible[0], visible.at(-1)];
    });
  await expect.poll(bounds).toEqual([160, 479]);
  await fill.uncheck();
  await expect
    .poll(() =>
      page.evaluate(
        () => window.timelineFixture.project().tracks[0].clips[0].props.transparentEffectEdges,
      ),
    )
    .toBe(true);
  let moved = false;
  for (const frame of [30, 40, 50, 60, 70, 80]) {
    await page.evaluate(async (f) => {
      window.timelineFixture.seek(f);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    }, frame);
    const [left, right] = await bounds();
    if (right - left > 310 && (left < 160 || right > 479)) {
      moved = true;
      break;
    }
  }
  expect(moved).toBe(true);
  await fill.check();
  await expect.poll(bounds).toEqual([160, 479]);
  await inspector.getByRole('button', { name: 'Video', exact: true }).click();
  await expect(inspector.getByText('Video effects', { exact: true })).toHaveCount(0);
  await inspector.getByRole('button', { name: 'Effects', exact: true }).click();
  await inspector.locator('summary').getByRole('button', { name: 'Remove effect' }).click();
  await expect(
    page.locator('.inspector-tabs').getByRole('button', { name: 'Effects', exact: true }),
  ).toHaveCount(0);
}

async function verifyEffectDrop(page) {
  await page.goto(server.resolvedUrls.local[0] + 'scripts/timeline-ui.html?effect-drop');
  await page.evaluate(() => {
    const fixture = window.timelineFixture;
    const project = fixture.project();
    const [video, ...tracks] = project.tracks;
    const clips = video.clips.map((clip, i) => ({ ...clip, start: i * 60, duration: 60 }));
    fixture.replaceProject({ ...project, tracks: [{ ...video, clips }, ...tracks] });
    fixture.seek(60);
  });
  const second = page.locator('[data-clip-id="second"]');
  await second.click();
  const first = await page.locator('[data-clip-id="photo"]').boundingBox();
  const card = page
    .locator('.video-effect-preset')
    .filter({ has: page.getByText('Camera Shake', { exact: true }) });
  await expect(page.locator('.preset-categories button').first()).toBeVisible();
  await expect(page.locator('.preset-categories img')).toHaveCount(0);
  await expect(card.locator('canvas')).toHaveAttribute('data-frame', /\d+/, { timeout: 15000 });
  await card.locator('strong').hover();
  await page.mouse.down();
  await page.mouse.move(first.x + first.width - 1, first.y + first.height / 2, { steps: 8 });
  await expect(page.locator('.clip-effect-target')).toHaveText('Apply Camera Shake to Photo');
  await page.mouse.up();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.timelineFixture
          .project()
          .tracks[0].clips.map((c) => [c.props.originalEffect, c.props.effectStrength]),
      ),
    )
    .toEqual([
      [expect.stringMatching(/^fx_camera_shake_/), 0.65],
      ['', 1],
    ]);
  const photo = page.locator('[data-clip-id="photo"]');
  const handle = photo.getByRole('button', { name: 'Trim effect start' });
  await handle.scrollIntoViewIfNeeded();
  const box = await handle.boundingBox();
  expect(
    await page.evaluate(
      ({ x, y, width, height }) =>
        document.elementFromPoint(x + width / 2, y + height / 2)?.outerHTML.slice(0, 220),
      box,
    ),
  ).toContain('Trim effect start');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + first.width / 4, box.y + box.height / 2, {
    steps: 6,
  });
  await page.mouse.up();
  const clipState = () => page.evaluate(() => window.timelineFixture.project().tracks[0].clips[0]);
  await expect.poll(async () => (await clipState()).props.effectRange?.[0]).toBeGreaterThan(0);
  await photo.getByRole('button', { name: 'Trim effect end' }).press('ArrowLeft');
  await expect.poll(async () => (await clipState()).props.effectRange?.[1]).toBe(59);
  expect(await clipState()).toMatchObject({ start: 0, duration: 60 });
}

async function verifyGapClose(page) {
  const original = await page.evaluate(() => {
    const project = window.timelineFixture.project();
    const [first, second] = project.tracks[0].clips;
    const moved = { ...second, start: first.duration + 300 };
    const tracks = [{ ...project.tracks[0], clips: [first, moved] }, ...project.tracks.slice(1)];
    window.timelineFixture.replaceProject({ ...project, tracks });
    return project;
  });
  const settle = () =>
    page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const clips = [...document.querySelectorAll('.timeline-clip')];
      await Promise.all(clips.flatMap((clip) => clip.getAnimations()).map((a) => a.finished));
    });
  await settle();
  const first = await page.locator('[data-clip-id="photo"]').boundingBox();
  const second = await page.locator('[data-clip-id="second"]').boundingBox();
  await page.mouse.click((first.x + first.width + second.x) / 2, first.y + first.height / 2);
  const gap = page.locator('.timeline-gap');
  await expect(gap).toHaveCount(0);
  await page.mouse.dblclick((first.x + first.width + second.x) / 2, first.y + first.height / 2);
  await expect(gap).toBeVisible();
  const box = await gap.boundingBox();
  expect(Math.abs(box.x - (first.x + first.width))).toBeLessThan(2);
  expect(Math.abs(box.x + box.width - second.x)).toBeLessThan(2);
  await page.screenshot({ path: path.join(directory, 'timeline-gap.png') });
  await page.getByRole('button', { name: /Delete gap/ }).click();
  await expect(gap).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.timelineFixture.project().tracks[0].clips[1].start))
    .toBe(original.tracks[0].clips[0].duration);
  await page.evaluate((project) => window.timelineFixture.replaceProject(project), original);
  await settle();
}

/** The player speed button steps 1× → 2× → 4× → 1×, and a typed speed plays faster. */
async function verifyPlayerSpeed(page) {
  const step = page.getByRole('button', { name: /^Player speed/ });
  const field = page.getByRole('spinbutton', { name: 'Player speed' });
  await expect(field).toHaveValue('1');
  for (const expected of ['2', '4', '1']) {
    await step.click();
    await expect(field).toHaveValue(expected);
  }
  await field.click();
  await field.press('Control+A');
  await field.press('Backspace');
  await expect(field).toHaveValue('');
  await field.pressSequentially('3.5');
  await field.press('Enter');
  await expect(field).toHaveValue('3.5');
  const frame = () => page.evaluate(() => window.timelineFixture.frame());
  await page.evaluate(() => window.timelineFixture.seek(0));
  const before = await frame();
  await page.locator('[data-action="play_pause"]').click();
  await page.waitForTimeout(1000);
  await page.locator('[data-action="play_pause"]').click();
  const advanced = (await frame()) - before;
  // One second at 30 fps is 30 frames at 1×; 3.5× covers about 105.
  expect(advanced).toBeGreaterThan(75);
  await page.screenshot({ path: path.join(directory, 'player-speed.png') });
  await step.click();
  await step.click();
  await expect(field).toHaveValue('1');
}

/** With the pointer setting, Ctrl + wheel zoom keeps the frame under the mouse in place. */
async function verifyPointerZoom(page) {
  await page.evaluate(() => localStorage.setItem('shrapwill-timeline-zoom-anchor-v1', 'pointer'));
  const host = page.locator('.timeline-scroll');
  const lane = page.locator('.track-lane').first();
  const box = await lane.boundingBox();
  const x = box.x + box.width * 0.7;
  const frameUnderPointer = () =>
    host.evaluate((el, clientX) => {
      const ppf = Number(el.querySelector('.track-lane').dataset.ppf);
      return (clientX - el.getBoundingClientRect().left + el.scrollLeft - 142) / ppf;
    }, x);
  await page.mouse.move(x, box.y + box.height / 2);
  for (let i = 0; i < 3; i++) {
    const before = await frameUnderPointer();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect.poll(() => host.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    expect(Math.abs((await frameUnderPointer()) - before)).toBeLessThan(2);
  }
  await page.evaluate(() => localStorage.removeItem('shrapwill-timeline-zoom-anchor-v1'));
  await page.locator('[data-action="zoom_fit"]').click();
}

/** Title style presets draw their lettering artwork, not empty tiles. */
async function verifyTitlePresets(page) {
  await page.goto(server.resolvedUrls.local[0] + 'scripts/timeline-ui.html?transform');
  await page.evaluate(() => {
    const p = window.timelineFixture.project();
    const [first, ...rest] = p.tracks[0].clips;
    const title = {
      text: 'Hello',
      style: 'plain',
      fontSize: 72,
      color: '#ffffff',
      imagePath: null,
    };
    const clips = [{ ...first, mediaId: null, title }, ...rest];
    window.timelineFixture.replaceProject({
      ...p,
      tracks: [{ ...p.tracks[0], clips }, ...p.tracks.slice(1)],
    });
  });
  await page.locator('.inspector-tabs').getByText('Titles', { exact: true }).click();
  const summary = page.locator('summary').filter({ hasText: /^Preset$/ });
  const grid = page.locator('.title-preset-grid');
  await expect(grid).toBeHidden();
  await summary.click();
  const art = grid.locator('.favorite-card .title-preset-swatch span').first();
  await expect(art).toBeVisible();
  const size = await art.evaluate((el) => [el.clientWidth, el.clientHeight]);
  expect(size[0]).toBeGreaterThan(30);
  expect(size[1]).toBeGreaterThan(30);
  const section = page.locator('details').filter({ has: summary });
  await section.screenshot({ path: path.join(directory, 'title-presets.png') });
  await summary.click();
  await expect(grid).toBeHidden();
}

/** Photo length is typed in seconds: the box clears with Backspace and Enter applies it. */
async function verifyPhotoDuration(page) {
  await page.goto(server.resolvedUrls.local[0] + 'scripts/timeline-ui.html?transform&photo');
  await verifyPlayerSpeed(page);
  await page.locator('.inspector-tabs').getByText('Speed', { exact: true }).click();
  const field = page.getByRole('spinbutton', { name: 'Photo duration (seconds)' });
  const duration = () =>
    page.evaluate(() => window.timelineFixture.project().tracks[0].clips[0].duration);
  const fps = await page.evaluate(() => window.timelineFixture.project().fps);
  const perSecond = typeof fps === 'number' ? fps : fps.num / fps.den;
  await field.click();
  await field.press('Control+A');
  await field.press('Backspace');
  await expect(field).toHaveValue('');
  await field.pressSequentially('2.5');
  await field.press('Enter');
  await expect.poll(duration).toBe(Math.round(2.5 * perSecond));
  await field.click();
  await field.press('Control+A');
  await field.press('Backspace');
  await field.press('Tab');
  await expect(field).toHaveValue('2.5');
  expect(await duration()).toBe(Math.round(2.5 * perSecond));
}

async function verifyPauseFrame(page) {
  const result = await page.evaluate(async () => {
    const { Compositor } = await import('/src/features/preview/Compositor.ts');
    const project = window.timelineFixture.project();
    const track = project.tracks[0];
    const clip = track.clips[0];
    const plan = {
      width: 64,
      height: 36,
      duration: clip.duration,
      fps: project.fps,
      clips: [
        {
          clip,
          trackId: track.id,
          kind: 'video',
          source: project.assets[0].path,
          width: 64,
          height: 36,
          audible: false,
          previewReady: true,
        },
      ],
    };
    const canvas = document.createElement('canvas');
    const compositor = new Compositor(canvas);
    const options = { muted: true, volume: 0, quality: 36 };
    const sample = () => {
      const pixel = new Uint8Array(4);
      const gl = compositor.gl;
      gl.readPixels(canvas.width / 2, canvas.height / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Array.from(pixel.slice(0, 3));
    };

    try {
      const deadline = performance.now() + 5000;
      while (performance.now() < deadline) {
        compositor.draw(plan, 33, { ...options, playing: true });
        if (sample()[2] > 200) break;
        await new Promise(requestAnimationFrame);
      }
      const before = sample();
      const video = compositor.players.get(clip.id).el;
      if (!video || video.paused || before[2] <= 200) throw Error('Test video did not play');

      // Simulate the short HAVE_METADATA interval while pausing triggers a seek.
      Object.defineProperty(video, 'readyState', { configurable: true, value: 1 });
      compositor.draw(plan, 33, { ...options, playing: false });
      const during = sample();
      delete video.readyState;
      const beforeNotify = compositor.dirty;
      video.dispatchEvent(new Event('canplay'));
      const retried = compositor.dirty > beforeNotify;
      compositor.draw(plan, clip.duration, { ...options, playing: false });
      return { before, during, retried, gap: sample() };
    } finally {
      compositor.destroy();
    }
  });
  expect(result.during).toEqual(result.before);
  expect(result.retried).toBe(true);
  expect(result.gap).toEqual([0, 0, 0]);
}

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await verifyKeyframeVisibility(page, server.resolvedUrls.local[0]);
  await verifyMovingOutline(page);
  await verifyEffectDrop(page);
  await page.goto(server.resolvedUrls.local[0] + 'scripts/timeline-ui.html');
  const divider = page.getByRole('slider', { name: 'Filter comparison divider' });
  await expect(divider).toBeVisible();
  const zoom = page.getByLabel('Timeline zoom', { exact: true });
  const fitDifference = () =>
    zoom.evaluate(async (input) => {
      const { timelineBounds } = await import('/src/features/timeline/geometry.ts');
      const width = document.querySelector('.timeline-scroll').clientWidth;
      return Math.abs(
        Number(input.value) - timelineBounds(window.timelineFixture.project(), width).fitZoom,
      );
    });
  await expect.poll(fitDifference).toBeLessThan(1e-9);
  await zoom.focus();
  await page.keyboard.press('Home');
  await expect
    .poll(async () => {
      const last = await page.locator('.ruler-tick span').last().textContent();
      return Number(last.split(':')[0]);
    })
    .toBeGreaterThanOrEqual(10);
  await page.locator('[data-action="zoom_fit"]').click();
  const trim = await page.locator('[data-clip-id="second"] .trim-handle.right').boundingBox();
  const host = page.locator('.timeline-scroll');
  const hostBox = await host.boundingBox();
  const right = hostBox.x + hostBox.width - 12;
  await page.mouse.move(trim.x + trim.width / 2, trim.y + trim.height / 2);
  await page.mouse.down();
  await page.mouse.move(right, trim.y + trim.height / 2);
  await expect.poll(() => host.evaluate((el) => el.scrollLeft)).toBeGreaterThan(hostBox.width);
  const movingEdge = await page.locator('[data-clip-id="second"]').boundingBox();
  expect(Math.abs(movingEdge.x + movingEdge.width - right)).toBeLessThan(45);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect.poll(() => host.evaluate((el) => el.scrollLeft)).toBe(0);
  const playhead = page.locator('.playhead');
  const playheadHandle = page.locator('.playhead-handle');
  await page.locator('[data-action="zoom_in"]').click();
  await host.evaluate((el) => el.scrollTo(55, 0));
  await expect(playhead).toBeHidden();
  await expect(playheadHandle).toBeHidden();
  await host.evaluate((el) => el.scrollTo(0, 0));
  await expect(playhead).toBeVisible();
  await expect(playheadHandle).toBeVisible();
  await page.locator('[data-action="zoom_fit"]').click();
  await verifyBoxSelection(page);
  await verifyGapClose(page);
  await verifyPointerZoom(page);
  const track = page.locator('.track-selector').first();
  await track.dblclick();
  const field = page.getByRole('textbox', { name: 'Track name' });
  await field.fill('Opening titles');
  await field.press('Enter');
  await expect(track).toHaveAccessibleName('Select track Opening titles');
  await track.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename track' }).click();
  await field.fill('Discard this name');
  await field.press('Escape');
  await expect(track).toHaveAccessibleName('Select track Opening titles');
  await track.click({ button: 'right' });
  const trackMenu = page.getByRole('menu', { name: 'Track actions' });
  const menuBox = await trackMenu.boundingBox();
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(page.viewportSize().height);
  const normalizeItem = trackMenu.getByRole('menuitem', { name: 'Normalize audio…' });
  await expect(normalizeItem).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(trackMenu).toHaveCount(0);
  const withoutAudio = await page.evaluate(() => {
    const fixture = window.timelineFixture;
    const original = fixture.project();
    const [first, ...tracks] = original.tracks;
    fixture.replaceProject({
      ...original,
      assets: original.assets.map((asset) => ({ ...asset, hasAudio: true })),
      tracks: [
        { ...first, clips: first.clips.map((c) => ({ ...c, audioEnabled: true })) },
        ...tracks,
      ],
    });
    return original;
  });
  await track.click({ button: 'right' });
  await trackMenu.getByRole('menuitem', { name: 'Normalize audio…' }).click();
  const normalizeDialog = page.getByRole('dialog', { name: 'Normalize audio' });
  await expect(normalizeDialog).toBeVisible();
  // Outside the desktop app the measurement cannot run, so the dialog reports why.
  await expect(normalizeDialog.getByRole('alert')).toContainText('desktop app');
  await expect(normalizeDialog.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(normalizeDialog).toHaveCount(0);
  await page.evaluate((project) => window.timelineFixture.replaceProject(project), withoutAudio);
  await expect(trackMenu).toHaveCount(0);
  await verifyRippleMotion(page, 'no-preference');
  await verifyRippleMotion(page, 'reduce');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const pixels = () =>
    page.getByTestId('preview-canvas').evaluate((canvas) => {
      const gl = canvas.getContext('webgl2');
      const data = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      const sampled = [];
      for (let i = 0; i < data.length; i += 400) sampled.push(...data.slice(i, i + 3));
      return sampled;
    });
  await expect
    .poll(async () => Math.max(...(await pixels())), { timeout: 30000 })
    .toBeGreaterThan(50);
  await divider.focus();
  await page.keyboard.press('Home');
  await page.waitForTimeout(100);
  const original = await pixels();
  await page.keyboard.press('End');
  await page.waitForTimeout(100);
  const filtered = await pixels();
  expect(filtered).not.toEqual(original);
  expect(Math.max(...filtered)).toBeGreaterThan(50);
  await page.keyboard.press('ArrowLeft');
  const rect = await page.locator('.filter-comparison').boundingBox();
  const handle = await divider.boundingBox();
  await page.mouse.move(handle.x, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * 0.25, rect.y + rect.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(divider).toHaveAttribute('aria-valuenow', '25');
  for (const width of [1366, 1920]) {
    await page.setViewportSize({ width, height: width === 1366 ? 768 : 1080 });
    await page.locator('[data-action="zoom_fit"]').click();
    await expect
      .poll(() =>
        page.locator('.timeline-scroll').evaluate((host) => host.scrollWidth - host.clientWidth),
      )
      .toBeLessThanOrEqual(2);
    await page.screenshot({ path: path.join(directory, `timeline-comparison-${width}.png`) });
  }
  const lane = page.locator('.track-lane').first();
  const box = await lane.boundingBox();
  const ppf = Number(await lane.getAttribute('data-ppf'));
  const ruler = await page.locator('.ruler').boundingBox();
  await page.mouse.click(box.x + 30, box.y + box.height / 2, { button: 'right' });
  const clipMenu = page.getByRole('menu', { name: 'Clip actions' });
  await expect(clipMenu).toBeVisible();
  await expect(clipMenu.getByText(/add (audio|video) track|ripple delete/i)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.mouse.click(box.x + 30, box.y + box.height / 2);
  const cropTool = page.getByRole('button', { name: 'Crop and Zoom', exact: true });
  await cropTool.click();
  const cropDialog = page.getByRole('dialog', { name: 'Crop and Zoom' });
  await cropDialog.getByLabel('Aspect ratio').selectOption({ label: '1:1' });
  const dimensions = cropDialog.getByLabel('Frame dimensions');
  await expect(dimensions).toHaveText('720 × 720 px');
  await page.setViewportSize({ width: 640, height: 480 });
  const applyCrop = cropDialog.getByRole('button', { name: 'Apply', exact: true });
  await expect(applyCrop).toBeInViewport({ ratio: 1 });
  const corner = await cropDialog.locator('[data-corner="nw"]').boundingBox();
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + 45, corner.y + 45, { steps: 5 });
  await page.mouse.up();
  const [cropWidth, cropHeight] = (await dimensions.innerText()).match(/\d+/g).map(Number);
  expect(cropWidth).toBeLessThan(720);
  expect(cropWidth).toBe(cropHeight);
  const movingFrame = cropDialog.locator('[data-frame="crop"]');
  const beforeMove = await movingFrame.boundingBox();
  const centerX = beforeMove.x + beforeMove.width / 2;
  const centerY = beforeMove.y + beforeMove.height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX - 12, centerY - 12, { steps: 4 });
  expect((await movingFrame.boundingBox()).x).toBeLessThan(beforeMove.x - 8);
  await page.mouse.move(centerX - 28, centerY - 28, { steps: 6 });
  await page.mouse.up();
  expect((await movingFrame.boundingBox()).x).toBeLessThan(beforeMove.x - 24);
  expect((await movingFrame.boundingBox()).y).toBeLessThan(beforeMove.y - 24);
  await expect(dimensions).toHaveText(`${cropWidth} × ${cropHeight} px`);
  await cropDialog.getByRole('button', { name: 'Reset' }).click();
  await expect(dimensions).toHaveText('720 × 720 px');
  await cropDialog.screenshot({ path: path.join(directory, 'crop-dialog-compact.png') });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await cropDialog.screenshot({ path: path.join(directory, 'crop-dialog.png') });
  await applyCrop.click();
  const properties = () =>
    page.evaluate(() => window.timelineFixture.project().tracks[0].clips[0].props);
  expect((await properties()).cropLeft).toBeGreaterThan(0);
  await cropTool.click();
  await cropDialog.getByText('Pan & Zoom', { exact: true }).click();
  await cropDialog.getByText('Apply', { exact: true }).click();
  const keys = (await properties()).keyframes.scale;
  expect(keys[1].value).toBeGreaterThan(keys[0].value);
  await page.mouse.click(box.x + 900 * ppf + 4, ruler.y + 15);
  await expect.poll(() => page.evaluate(() => window.timelineFixture.frame())).toBe(900);
  await page.locator('[data-action="snapping"]').click();
  await page.mouse.click(box.x + 900 * ppf + 4, ruler.y + 15);
  await expect.poll(() => page.evaluate(() => window.timelineFixture.frame())).not.toBe(900);
  await page.locator('[data-action="auto_ripple"]').click();
  await expect
    .poll(() => page.evaluate(() => window.timelineFixture.project().autoRipple))
    .toBe(true);
  await expect(page.locator('[data-action="magnetic_timeline"]')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.locator('[data-action="magnetic_timeline"]')).toHaveText('');
  await page.locator('.track-head').first().click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Add Video Track', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Add Audio Track', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.timelineFixture.project().tracks.length))
    .toBe(3);
  await expect(page.locator('.timeline-footer')).not.toContainText('to play');
  await page.locator('.timeline-footer').evaluate((footer) => {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(footer);
    selection.removeAllRanges();
    selection.addRange(range);
    window.copiedText = false;
    document.addEventListener(
      'copy',
      () => {
        window.copiedText = true;
      },
      { once: true },
    );
  });
  const before = await page.evaluate(() => window.timelineFixture.dispatched().length);
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => window.copiedText)).toBe(true);
  expect(await page.evaluate(() => window.timelineFixture.dispatched().length)).toBe(before);
  await page.locator('[data-clip-id="photo"]').click();
  expect(await page.evaluate(() => window.getSelection().toString())).toBe('');
  await page.locator('[data-action="zoom_in"]').click();
  await expect.poll(fitDifference).toBeGreaterThan(0.001);
  await page.evaluate(() =>
    window.timelineFixture.replaceProject({
      ...window.timelineFixture.project(),
      id: 'opened-project',
    }),
  );
  await expect.poll(fitDifference).toBeLessThan(1e-9);
  await page.setViewportSize({ width: 1366, height: 960 });
  await page.goto(server.resolvedUrls.local[0] + 'scripts/timeline-ui.html?transform');
  const transform = page
    .locator('.inspector-section')
    .filter({ has: page.getByText('Transform', { exact: true }) });
  const setField = async (label, value) => {
    const field = transform.getByRole('spinbutton', { name: label, exact: true });
    await field.fill(String(value));
    await field.press('Enter');
  };
  await expect(transform.getByRole('switch', { name: 'Enable Transform' })).toBeChecked();
  const footageBlur = page.locator('.inspector-section').filter({
    has: page.getByRole('switch', { name: 'Enable Motion Blur', exact: true }),
  });
  const shutter = transform.getByRole('button', { name: 'Motion Blur', exact: true });
  const angle = transform.getByRole('spinbutton', { name: 'Shutter Angle value' });
  await expect(angle).toBeVisible();
  await expect(angle).toBeDisabled();
  await expect(angle).toHaveValue('180.00');
  await expect(transform.getByRole('spinbutton', { name: 'Shutter Phase value' })).toHaveValue(
    '-90.00',
  );
  await expect(transform.getByRole('slider', { name: 'Samples' })).toHaveValue('16');
  await shutter.click();
  await expect(angle).toBeHidden();
  await shutter.click();
  await expect(footageBlur.getByRole('switch')).toBeDisabled();
  await expect(footageBlur.getByRole('slider', { name: 'Range' })).toBeVisible();
  await expect(page.locator('.inspector').getByText('Video effects', { exact: true })).toHaveCount(
    0,
  );
  await expect(page.locator('.inspector').getByText('Crop', { exact: true })).toHaveCount(0);
  const widthField = transform.getByRole('spinbutton', { name: 'Width value' });
  await setField('Width value', 5);
  await widthField.click();
  expect(await widthField.evaluate((input) => [input.selectionStart, input.selectionEnd])).toEqual([
    0, 4,
  ]);
  await widthField.press('Backspace');
  await expect(widthField).toHaveValue('');
  await widthField.press('Enter');
  await expect(widthField).toHaveValue('1.00');
  await transform.getByRole('button', { name: 'Reset Width' }).click();
  await expect(widthField).toHaveValue('100.00');
  await widthField.click();
  await widthField.press('Backspace');
  await widthField.press('Tab');
  await expect(widthField).toHaveValue('100.00');
  await expect(widthField).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await transform.getByRole('button', { name: 'Link width and height' }).click();
  await setField('Width value', 80);
  await expect(transform.getByRole('spinbutton', { name: 'Height value' })).toHaveValue('100.00');
  for (const label of [
    'Position X',
    'Position Y',
    'Anchor Point X',
    'Anchor Point Y',
    'Rotation value',
    'Corner Radius value',
  ]) {
    const field = transform.getByRole('spinbutton', { name: label, exact: true });
    await expect(field).toHaveValue('0.00');
    await expect(field).toHaveCSS('cursor', 'ew-resize');
  }
  const posX = await transform
    .getByRole('spinbutton', { name: 'Position X', exact: true })
    .boundingBox();
  await page.mouse.move(posX.x + posX.width / 2, posX.y + posX.height / 2);
  await page.mouse.down();
  await page.mouse.move(posX.x + posX.width / 2 - 40, posX.y + posX.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await properties()).x).toBe(-4);
  await transform.getByRole('button', { name: 'Add Height keyframe' }).click();
  await setField('Height value', 70);
  await expect.poll(async () => (await properties()).keyframes.scaleY[0].value).toBe(0.7);
  await transform.getByRole('button', { name: 'Add Position keyframe' }).click();
  await page.evaluate(() => window.timelineFixture.seek(30));
  await setField('Position X', 100);
  await setField('Position Y', 40);
  await setField('Anchor Point X', 50);
  await setField('Corner Radius value', 25);
  await transform.getByRole('switch', { name: 'Path Curve' }).check();
  const pathOverlay = page.getByTestId('motion-path');
  await expect(pathOverlay).toBeVisible();
  await expect
    .poll(() =>
      pathOverlay.evaluate((canvas) =>
        canvas
          .getContext('2d')
          .getImageData(0, 0, canvas.width, canvas.height)
          .data.some((value) => value > 0),
      ),
    )
    .toBe(true);
  await transform.getByRole('switch', { name: 'Motion Blur' }).check();
  await setField('Shutter Angle value', 360);
  expect((await properties()).video.motionBlur).toBe(1);
  expect((await properties()).cornerRadius).toBe(0.25);
  expect((await properties()).anchorX).toBe(50);
  await expect.poll(async () => Math.max(...(await pixels()))).toBeGreaterThan(50);
  for (const label of ['Shutter Angle', 'Shutter Phase', 'Samples']) {
    await transform
      .getByRole('button', { name: 'Add ' + label + ' keyframe', exact: true })
      .click();
  }
  await page.evaluate(() => window.timelineFixture.seek(40));
  await setField('Shutter Angle value', 90);
  await setField('Shutter Phase value', -45);
  await setField('Samples value', 8);
  const blurKeys = (await properties()).keyframes;
  expect(blurKeys.motionBlur.map((k) => k.value)).toEqual([1, 0.25]);
  expect(blurKeys.shutterPhase.map((k) => k.value)).toEqual([-90, -45]);
  expect(blurKeys.shutterSamples.map((k) => k.value)).toEqual([16, 8]);
  await transform.getByRole('button', { name: 'Previous Samples keyframe' }).click();
  await expect(angle).toHaveValue('360.00');
  await expect(transform.getByRole('slider', { name: 'Samples' })).toHaveValue('16');
  await transform.screenshot({ path: path.join(directory, 'transform-inspector.png') });
  await transform.getByRole('button', { name: 'Reset Transform' }).click();
  await expect.poll(async () => (await properties()).scaleY).toBeUndefined();
  await expect(pathOverlay).toHaveCount(0);

  const videoFixture = path.join(directory, 'crop-preview-fixture.webm');
  execFileSync(path.join(sourceRoot, '../App/ffmpeg.exe'), [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=red:s=64x36:r=30:d=1[red];color=blue:s=64x36:r=30:d=1[blue];[red][blue]concat=n=2:v=1:a=0',
    '-c:v',
    'libvpx-vp9',
    videoFixture,
  ]);
  const videoBytes = fs.readFileSync(videoFixture);
  const videoResponse = Promise.withResolvers();
  await page.route('**/crop-preview-fixture.webm', async (route) => {
    await videoResponse.promise;
    const range = route
      .request()
      .headers()
      .range?.match(/^bytes=(\d+)-(\d*)$/);
    if (!range) {
      await route.fulfill({
        contentType: 'video/webm',
        body: videoBytes,
        headers: { 'accept-ranges': 'bytes' },
      });
      return;
    }
    const first = Number(range[1]);
    const last = range[2]
      ? Math.min(Number(range[2]), videoBytes.length - 1)
      : videoBytes.length - 1;
    await route.fulfill({
      status: 206,
      contentType: 'video/webm',
      body: videoBytes.subarray(first, last + 1),
      headers: {
        'accept-ranges': 'bytes',
        'content-range': `bytes ${first}-${last}/${videoBytes.length}`,
      },
    });
  });
  await page.evaluate(() => {
    const fixture = window.timelineFixture;
    const project = fixture.project();
    const asset = {
      ...project.assets[0],
      kind: 'video',
      duration: 2,
      path: '/crop-preview-fixture.webm',
    };
    const track = project.tracks[0];
    fixture.replaceProject({
      ...project,
      assets: [asset],
      tracks: [
        {
          ...track,
          clips: [{ ...track.clips[0], sourceIn: 0.4, duration: 45 }, ...track.clips.slice(1)],
        },
      ],
    });
    fixture.seek(33);
  });
  await page.locator('[data-clip-id="photo"]').click();
  await footageBlur.getByRole('switch').check();
  await expect(footageBlur.getByRole('slider', { name: 'Range' })).toHaveValue('40');
  await expect(footageBlur.getByRole('slider', { name: 'Intensity' })).toHaveValue('50');
  await expect(footageBlur.getByLabel('Direction')).toHaveValue('centered');
  await footageBlur.getByLabel('Direction').selectOption('forward');
  await expect.poll(async () => (await properties()).video.blurDirection).toBe('forward');
  await expect(transform.getByRole('switch', { name: 'Motion Blur' })).not.toBeChecked();
  await footageBlur.getByRole('switch').uncheck();
  await cropTool.click();
  const cropVideo = cropDialog.locator('video');
  try {
    await expect(page.locator('.crop-dialog video')).toBeAttached();
    await expect(cropDialog).toHaveCount(0);
  } finally {
    videoResponse.resolve();
  }
  await expect(cropVideo).toHaveAttribute('data-ready', 'true', { timeout: 12000 });
  const sampled = await cropVideo.evaluate((video) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, 1, 1);
    return Array.from(context.getImageData(0, 0, 1, 1).data);
  });
  expect(sampled[0]).toBeLessThan(25);
  expect(sampled[2]).toBeGreaterThan(200);
  await cropDialog.getByRole('button', { name: 'Cancel' }).click();

  await page.goto(server.resolvedUrls.local[0] + 'scripts/timeline-ui.html?player');
  await page.evaluate(() => {
    const fixture = window.timelineFixture;
    const p = fixture.project();
    const bottom = p.tracks[0];
    const overlay = {
      ...bottom.clips[0],
      id: 'overlay',
      name: 'Overlay',
      props: { ...bottom.clips[0].props, scale: 0.5 },
    };
    fixture.replaceProject({
      ...p,
      tracks: [{ ...bottom, id: 'top', clips: [overlay] }, ...p.tracks],
    });
  });
  const player = page.getByTestId('player-selection-frame');
  const stage = await player.boundingBox();
  const center = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 };
  const outline = player.locator('.player-layer-outline[data-clip="overlay"]');
  await page.locator('[data-clip-id="overlay"]').click();
  await expect(outline).toHaveCount(0);
  await page.mouse.move(center.x, center.y);
  await expect(outline).toHaveCount(0);
  await page.mouse.click(center.x, center.y);
  await expect(outline).toHaveAttribute('data-selected', 'true');
  await expect(
    page.locator('.inspector').getByRole('spinbutton', { name: 'Width value' }),
  ).toHaveValue('50.00');
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 4, center.y - 3);
  const verticalGuide = player.locator('.player-guide-x');
  const horizontalGuide = player.locator('.player-guide-y');
  await expect(verticalGuide).toHaveCSS('border-left-style', 'dotted');
  await expect(horizontalGuide).toHaveCSS('border-top-style', 'dotted');
  const centeredBounds = await outline.boundingBox();
  expect(Math.abs(centeredBounds.x + centeredBounds.width / 2 - center.x)).toBeLessThan(1);
  expect(Math.abs(centeredBounds.y + centeredBounds.height / 2 - center.y)).toBeLessThan(1);
  const cornerX = center.x - (stage.width - centeredBounds.width) / 2;
  const cornerY = center.y + (stage.height - centeredBounds.height) / 2;
  await page.mouse.move(cornerX + 3, cornerY - 4);
  const alignedBounds = await outline.boundingBox();
  expect(Math.abs(alignedBounds.x - stage.x)).toBeLessThan(1);
  expect(Math.abs(alignedBounds.y + alignedBounds.height - stage.y - stage.height)).toBeLessThan(1);
  await expect(verticalGuide).toBeVisible();
  await expect(horizontalGuide).toBeVisible();
  await page.mouse.move(center.x + 36, center.y + 20, { steps: 8 });
  await expect(verticalGuide).toHaveCount(0);
  await expect(horizontalGuide).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(async () => (await properties()).x).toBeGreaterThan(0);
  const resizeHandle = await outline.locator('[data-player-corner="se"]').boundingBox();
  await page.mouse.move(resizeHandle.x + 5, resizeHandle.y + 5);
  await page.mouse.down();
  await page.mouse.move(resizeHandle.x + 40, resizeHandle.y + 25, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await properties()).scale).toBeGreaterThan(0.5);
  await page.screenshot({ path: path.join(directory, 'player-selection.png') });
  await page.mouse.click(stage.x + 8, stage.y + 8);
  await expect(player.locator('[data-clip="photo"][data-selected="true"]')).toBeVisible();
  await page.mouse.click(center.x, center.y);
  await expect(outline).toHaveAttribute('data-selected', 'true');
  await cropTool.click();
  await expect(cropDialog.locator('.crop-stage canvas')).toBeVisible();
  await cropDialog.getByLabel('Aspect ratio').selectOption('16:9');
  const resizeCrop = await cropDialog.locator('[data-corner="se"]').boundingBox();
  await page.mouse.move(resizeCrop.x + 5, resizeCrop.y + 5);
  await page.mouse.down();
  await page.mouse.move(resizeCrop.x - 88, resizeCrop.y - 50, { steps: 8 });
  await page.mouse.up();
  await cropDialog.getByRole('button', { name: 'Apply', exact: true }).click();
  expect(await properties()).toMatchObject({ scale: 1, x: 0, y: 0, cropPreset: '16:9' });
  expect((await properties()).cropRight).toBeGreaterThan(0.1);
  await expect
    .poll(async () => Math.abs((await outline.boundingBox()).width - stage.width))
    .toBeLessThan(1);
  await cropTool.click();
  await expect(cropDialog.getByLabel('Aspect ratio')).toHaveValue('16:9');
  await cropDialog.getByRole('button', { name: 'Cancel' }).click();
  await page.evaluate(() => {
    const fixture = window.timelineFixture;
    const p = fixture.project();
    fixture.replaceProject({
      ...p,
      tracks: [{ ...p.tracks[0], locked: true }, ...p.tracks.slice(1)],
    });
  });
  await expect(outline.locator('[data-player-corner]')).toHaveCount(0);
  await expect(
    page.locator('.inspector').getByRole('spinbutton', { name: 'Width value' }),
  ).toBeDisabled();
  await page.evaluate(() => {
    const fixture = window.timelineFixture;
    const p = fixture.project();
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.font = '32px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Gelato Night', 640, 360);
    const track = p.tracks[0];
    const title = {
      ...track.clips[0],
      id: 'visible-title',
      name: 'Gelato Night',
      mediaId: null,
      props: p.tracks[1].clips[0].props,
      title: {
        text: 'Gelato Night',
        style: 'default',
        fontSize: 32,
        color: '#ffffff',
        imagePath: canvas.toDataURL(),
      },
    };
    fixture.replaceProject({
      ...p,
      tracks: [{ ...track, id: 'title-track', locked: false, clips: [title] }, ...p.tracks],
    });
  });
  await expect
    .poll(() => page.evaluate(() => window.timelineFixture.decoded('visible-title')))
    .toBe(true);
  const titleOutline = player.locator('[data-clip="visible-title"]');
  await page.mouse.move(center.x - stage.width / 4, center.y);
  await expect(titleOutline).toHaveCount(0);
  await page.mouse.move(center.x, center.y);
  await expect(titleOutline).toHaveCount(0);
  await page.mouse.click(center.x, center.y);
  await expect(titleOutline).toHaveAttribute('data-selected', 'true');
  expect((await titleOutline.boundingBox()).width).toBeLessThan(stage.width / 4);
  const outlineSwitch = page.getByRole('switch', { name: 'Enable Outline' });
  await outlineSwitch.press('Space');
  expect(await page.evaluate(() => window.timelineFixture.dispatched())).not.toContain(
    'play_pause',
  );
  await expect(
    page.locator('.inspector').getByRole('button', { name: 'Titles', exact: true }),
  ).toHaveClass(/active/);
  await page.screenshot({ path: path.join(directory, 'player-title-selection.png') });
  await page.evaluate(() => {
    const fixture = window.timelineFixture;
    const p = fixture.project();
    const track = p.tracks.find(({ id }) => id === 'v1');
    const clip = { ...track.clips[0], id: 'warm-video', sourceIn: 0.4, duration: 45 };
    const asset = {
      ...p.assets[0],
      kind: 'video',
      duration: 2,
      path: '/crop-preview-fixture.webm',
    };
    fixture.replaceProject({ ...p, assets: [asset], tracks: [{ ...track, clips: [clip] }] });
    fixture.seek(33);
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const fixture = window.timelineFixture;
        const fps = fixture.project().fps;
        return fixture.frameReady(
          'warm-video',
          '/crop-preview-fixture.webm',
          0.4 + (33 * fps.den) / fps.num,
        );
      }),
    )
    .toBe(true);
  await page.locator('[data-clip-id="warm-video"]').click();
  await cropTool.click();
  const frozenVideo = cropDialog.locator('.crop-stage canvas');
  await expect(frozenVideo).toBeVisible();
  const frozenPixel = await frozenVideo.evaluate((canvas) =>
    Array.from(canvas.getContext('2d').getImageData(0, 0, 1, 1).data),
  );
  expect(frozenPixel[0]).toBeLessThan(25);
  expect(frozenPixel[2]).toBeGreaterThan(200);
  await cropDialog.getByRole('button', { name: 'Cancel' }).click();
  await verifyPauseFrame(page);
  await verifyPhotoDuration(page);
  await verifyTitlePresets(page);
  expect(errors).toEqual([]);
  console.log(
    'PASS: player editing, crop framing and preview, Transform editing, and timeline tools',
  );
} finally {
  await browser?.close();
  await server.close();
}
