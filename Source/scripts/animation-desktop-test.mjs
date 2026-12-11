import { chromium, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { qaDir, debugUrl } from './test-support/paths.mjs';
const browser = await chromium.connectOverCDP(debugUrl());
try {
  const page = browser.contexts()[0].pages()[0];
  await page.getByRole('button', { name: 'New project', exact: true }).waitFor();
  const invoke = (cmd, args = {}) =>
    page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args });
  const snapshot = async () => (await invoke('startup')).snapshot;
  await invoke('open_project', { path: path.join(qaDir, 'Validation.cutline') });
  if (await page.locator('.launcher').count()) await page.locator('.launcher-top>button').click();
  const original = (await snapshot()).project;
  const track = original.tracks.find((t) => t.kind === 'video' && t.clips.some((c) => !c.title));
  const clip = track.clips.find((c) => !c.title);
  const current = async () =>
    (await snapshot()).project.tracks.flatMap((t) => t.clips).find((c) => c.id === clip.id);
  const timing = (p) =>
    p.tracks.flatMap((t) =>
      t.clips.map((c) => [c.id, c.start, c.duration, c.sourceIn, c.mediaId, c.link]),
    );
  const primary = (name) =>
    page.locator('.inspector-tabs').getByRole('button', { name, exact: true });
  const select = async () => page.locator('[data-clip-id="' + clip.id + '"]').click();
  await select();
  await primary('Video').click();
  await expect(page.getByLabel('Clip transition', { exact: true })).toHaveCount(0);
  await primary('Animation').click();
  await expect(page.getByLabel('Clip transition', { exact: true })).toHaveCount(0);
  const revision = (await snapshot()).revision;
  await page.getByRole('radio', { name: 'No Motion', exact: true }).click();
  expect((await snapshot()).revision).toBe(revision);
  await page.getByRole('tab', { name: 'Keyframe Presets', exact: true }).click();
  const playhead = await page.locator('.player-status>span:first-child').textContent();
  await page.getByRole('radio', { name: 'Slide Left', exact: true }).click();
  await expect
    .poll(async () => (await current()).props.animation?.keyframe)
    .toBe('local-slide-left');
  await expect(page.locator('.player-status>span:first-child')).toHaveText(playhead);
  expect(timing((await snapshot()).project)).toEqual(timing(original));
  const saved = path.join(qaDir, 'Animation-inspector.cutline');
  await invoke('save', { path: saved });
  await invoke('history', { direction: 'undo' });
  expect((await current()).props.animation).toBeNull();
  await invoke('open_project', { path: saved });
  await select();
  await primary('Animation').click();
  expect((await current()).props.animation.keyframe).toBe('local-slide-left');
  await page.getByRole('tab', { name: 'Motion Presets', exact: true }).click();
  await page.getByRole('tab', { name: 'Out', exact: true }).click();
  await page.getByRole('radio', { name: 'Fade In', exact: true }).click();
  await expect
    .poll(async () => (await current()).props.animation?.outPreset)
    .toBe('local-out-local-motion-fade');
  expect((await current()).props.animation.keyframe).toBe('local-slide-left');
  expect(timing((await snapshot()).project)).toEqual(timing(original));
  await invoke('history', { direction: 'undo' });
  expect((await current()).props.animation.outPreset).toBe('');
  // Downloaded motions: a translated shader In motion, then a Combo, which replaces In/Out.
  const motions = await invoke('content_motions');
  const usable = (scene, shader) =>
    motions.find(
      (m) =>
        !m.titles &&
        m.scene === scene &&
        !m.unavailable &&
        (shader ? !!m.shaderKind : !m.shaderKind && Object.keys(m.curves).length > 0),
    );
  const shaderIn = usable('animation_scene_in', true);
  const shaderCombo = usable('animation_scene_combo', true);
  const curveCombo = usable('animation_scene_combo', false);
  expect(shaderIn && shaderCombo && curveCombo).toBeTruthy();
  const grid = page.getByRole('radiogroup', { name: 'Motion Presets' });
  await page.getByRole('tab', { name: 'In', exact: true }).click();
  await grid.getByRole('radio', { name: shaderIn.name, exact: true }).first().click();
  await expect.poll(async () => (await current()).props.animation?.inPreset).toBe(shaderIn.id);
  // An In motion drawn from an After Effects layout (one file per output aspect).
  const layoutIn = motions.find(
    (m) => m.shaderKind?.includes('_script_28_black_flash_impact_') && !m.unavailable,
  );
  expect(layoutIn).toBeTruthy();
  await grid.getByRole('radio', { name: layoutIn.name, exact: true }).first().click();
  await expect.poll(async () => (await current()).props.animation?.inPreset).toBe(layoutIn.id);
  await page.waitForTimeout(10000);
  const layoutFrames = [];
  const { fps } = (await snapshot()).project;
  const clipSeconds = (clip.duration * fps.den) / fps.num;
  // The In motion lasts one second: halfway, near its end, and long after.
  for (const [name, seconds] of [
    ['half', 0.5],
    ['late', 0.8],
    ['after', Math.max(2, clipSeconds * 0.6)],
  ]) {
    const at = Math.min(0.95, seconds / clipSeconds);
    const box = await page.locator('[data-clip-id="' + clip.id + '"]').boundingBox();
    const ruler = await page.locator('.ruler').boundingBox();
    await page.mouse.click(box.x + box.width * at, ruler.y + 15);
    await page.waitForTimeout(800);
    layoutFrames.push(
      await page
        .locator('.preview-panel canvas')
        .first()
        .screenshot({ path: path.join(qaDir, `animation-layout-${name}.png`) }),
    );
  }
  expect(layoutFrames[0].equals(layoutFrames[1])).toBe(false);
  expect(layoutFrames[1].equals(layoutFrames[2])).toBe(false);
  await page.getByRole('tab', { name: 'Combo', exact: true }).click();
  expect(await grid.getByRole('radio').count()).toBeGreaterThan(50);
  const picked = Date.now();
  await grid.getByRole('radio', { name: shaderCombo.name, exact: true }).first().click();
  await expect
    .poll(async () => (await current()).props.animation?.comboPreset, { timeout: 20000 })
    .toBe(shaderCombo.id);
  const pickTime = Date.now() - picked;
  console.log(`Combo applied after ${pickTime} ms.`);
  // Shader programs compile in the background, so picking one must not stall the editor.
  expect(pickTime).toBeLessThan(2000);
  expect((await current()).props.animation.inPreset).toBe('');
  await expect(page.getByRole('slider', { name: 'Duration (s)' })).toBeInViewport();
  const duration = page.getByRole('spinbutton', { name: 'Duration (s) value' });
  await duration.fill('0.5');
  await duration.press('Enter');
  await expect
    .poll(async () => (await current()).props.animation.comboFrames)
    .toBe(Math.round((0.5 * fps.num) / fps.den));
  await invoke('history', { direction: 'undo' });
  expect((await current()).props.animation.comboFrames).toBeUndefined();
  // Large programs keep compiling in the background; the paused preview redraws by itself.
  await page.waitForTimeout(10000);
  for (const [name, at] of [
    ['start', 0.15],
    ['middle', 0.5],
  ]) {
    const box = await page.locator('[data-clip-id="' + clip.id + '"]').boundingBox();
    const ruler = await page.locator('.ruler').boundingBox();
    await page.mouse.click(box.x + box.width * at, ruler.y + 15);
    await page.waitForTimeout(800);
    await page
      .locator('.preview-panel canvas')
      .first()
      .screenshot({ path: path.join(qaDir, `animation-combo-${name}.png`) });
  }
  const curvePicked = Date.now();
  await grid.getByRole('radio', { name: curveCombo.name, exact: true }).first().click();
  await expect
    .poll(async () => (await current()).props.animation?.comboPreset, { timeout: 20000 })
    .toBe(curveCombo.id);
  console.log(`Keyframe combo applied after ${Date.now() - curvePicked} ms.`);
  expect(timing((await snapshot()).project)).toEqual(timing(original));
  await invoke('history', { direction: 'undo' });
  await invoke('history', { direction: 'undo' });
  await invoke('history', { direction: 'undo' });
  expect((await current()).props.animation?.comboPreset ?? '').toBe('');
  await page.getByRole('tab', { name: 'Out', exact: true }).click();
  await invoke('edit', { operation: { type: 'set_track', id: track.id, locked: true } });
  await expect(page.getByRole('radio', { name: 'Fade In', exact: true })).toBeDisabled();
  await page
    .locator('.inspector')
    .screenshot({ path: path.join(qaDir, 'inspector-animation.png'), animations: 'disabled' });
  const persisted = JSON.parse(await fs.readFile(saved, 'utf8'));
  expect(
    persisted.tracks.flatMap((t) => t.clips).find((c) => c.id === clip.id).props.animation.keyframe,
  ).toBe('local-slide-left');
  console.log(
    'PASS: Animation placement, In/Out/Combo, downloaded shader motions and keyframe selection, source/timing preservation, Undo, save/reopen and locks.',
  );
} finally {
  await browser.close();
}
