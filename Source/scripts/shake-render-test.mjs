import { readManifest } from './source-pack/index.mjs';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0] + 'src/types.ts', { waitUntil: 'commit' });
  const wobble = readManifest('effects').entries.find((e) => e.name === 'Slight Wobble');
  const result = await page.evaluate(async (wobble) => {
    const { SourcePass } = await import('/src/features/preview/ported/SourcePass.ts');
    const { defaults } = await import('/src/types.ts');
    const entries = (await import('/src/features/preview/ported/effects-manifest.json')).default;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const gl = canvas.getContext('webgl2');
    const input = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, input);
    const bytes = new Uint8Array(128 * 128 * 4);
    for (let i = 0; i < bytes.length; i += 4) {
      bytes.fill((i / 4) % 128 >= 64 ? 255 : 0, i, i + 3);
      bytes[i + 3] = 255;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 128, 128, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
    for (const filter of [gl.TEXTURE_MAG_FILTER, gl.TEXTURE_MIN_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
    const pass = new SourcePass(gl, () => {});
    const fb = gl.createFramebuffer();
    const tested = [];
    let moving = 0;
    for (const e of entries.filter((e) => e.body.includes('#define SHRAPWILL_MOTION_STRENGTH'))) {
      for (const strength of [0.6, 1]) {
        const props = { ...defaults, originalEffect: e.kind, effectStrength: strength };
        const clock = { elapsed: 0.3, duration: 2, fps: 30, width: 128, height: 128 };
        const deadline = performance.now() + 10000;
        while (!pass.ready(props, clock)) {
          if (performance.now() > deadline) throw Error('Shader not ready: ' + e.kind);
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        const out = pass.apply(input, props, clock);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
        const row = new Uint8Array(128 * 4);
        gl.readPixels(0, 64, 128, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
        let soft = 0,
          edges = 0;
        for (let i = 0; i < row.length; i += 4) {
          const r = row[i];
          if (row[i + 1] !== r || row[i + 2] !== r || row[i + 3] !== 255)
            throw Error('Split channels: ' + e.name);
          if (r > 4 && r < 251) soft++;
          if (i && r >= 128 && row[i - 4] < 128) {
            edges++;
            if (Math.abs(i / 4 - 64) > 1) moving++;
          }
        }
        if (edges !== 1 || soft > 2)
          throw Error('Doubled or missing edge: ' + e.kind + ' edges=' + edges + ' soft=' + soft);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      tested.push(e.name);
    }
    const renderRow = async (props, at = 0.45, y = 64) => {
      const clock = { elapsed: at, duration: 2, fps: 30, width: 128, height: 128 };
      const end = performance.now() + 15000;
      while (!pass.ready(props, clock)) {
        if (performance.now() > end) throw Error('Shader preparation timed out');
        await new Promise((r) => setTimeout(r, 20));
      }
      const out = pass.apply(input, props, clock);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
      const row = new Uint8Array(512);
      gl.readPixels(0, y, 128, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return row;
    };
    const { installPackPrograms, portedShader, supportsElementMotion } = await import(
      '/src/features/preview/ported/registry.ts'
    );
    const arbitrary = {
      kind: 'test_spatial_recipe',
      family: 'effect',
      status: 'shader',
      sceneInputs: 1,
      body: 'vec4 FUNCNAME(vec2 tc){return INPUT(tc);}',
      passes: [
        {
          inputs: [0],
          body: 'vec4 FUNCNAME(vec2 tc){ return INPUT(tc + vec2(.15*sin(3.14159*u_global_time/u_total_time),0.));}',
        },
        { inputs: [-1], body: 'vec4 FUNCNAME(vec2 tc){return INPUT(tc);}' },
      ],
    };
    installPackPrograms([arbitrary]);
    if (!supportsElementMotion(portedShader(arbitrary.kind)))
      throw Error('Unlisted motion was not recognized');
    const options = {
      ...defaults,
      originalEffect: arbitrary.kind,
      effectDirection: 'both',
      effectLoop: true,
      transparentEffectEdges: true,
    };
    const left = await renderRow(options, 0.2);
    const right = await renderRow(options, 0.7);
    if (left[511] !== 0 || right[3] !== 0 || left[3] !== 255 || right[511] !== 255)
      throw Error('Unlisted motion did not expose opposite edges');
    if (!(await renderRow(options, 1.2)).every((v, i) => v === left[i]))
      throw Error('Unlisted motion failed to loop');
    if (wobble) {
      const { installPackPrograms, portedShader, supportsElementMotion } = await import(
        '/src/features/preview/ported/registry.ts'
      );
      installPackPrograms([wobble]);
      if (!supportsElementMotion(portedShader(wobble.kind)))
        throw Error('Missing Slight Wobble controls');
      const options = {
        ...defaults,
        originalEffect: wobble.kind,
        effectLoop: true,
        effectDirection: 'both',
        transparentEffectEdges: true,
      };
      const first = await renderRow(options, 0.2, 2);
      const other = await renderRow(options, 0.7, 2);
      const repeated = await renderRow(options, 1.2, 2);
      if (!first.every((v, i) => v === repeated[i])) throw Error('Wobble loop did not repeat');
      if (
        !first.some((v, i) => i % 4 === 3 && v === 0 && other[i] === 255) ||
        !other.some((v, i) => i % 4 === 3 && v === 0 && first[i] === 255)
      )
        throw Error('Wobble did not expose opposite corners');
      const filled = await renderRow({ ...options, transparentEffectEdges: false }, 0.2, 2);
      if (!filled.every((v, i) => i % 4 !== 3 || v === 255))
        throw Error('Filled wobble lost opacity');
    }
    const mild = {
      ...defaults,
      originalEffect: 'fx_mild_shake_bab9cb7f',
      effectPower: 60,
      effectGradual: 0.01,
      effectSpeed: 80,
    };
    const sharp = await renderRow(mild);
    for (const settings of [
      { effectPower: 0 },
      { effectSpeed: 10 },
      { effectGradual: 100 },
      { effectRgb: true },
      { effectBlur: true },
    ]) {
      const changed = await renderRow({ ...mild, ...settings });
      if (!changed.some((v, i) => v !== sharp[i]))
        throw Error('Control did not affect Mild Shake: ' + JSON.stringify(settings));
    }
    const mask = { shape: 'rectangle', x: 0.5, y: 0.75, width: 1, height: 0.5, invert: false };
    const untouched = await renderRow({ ...mild, effectMask: mask }, 0.45, 12);
    if (!untouched.every((v, i) => v === bytes[i]))
      throw Error('Effect mask changed pixels outside its bounds');
    const jitter = { ...defaults, originalEffect: 'fx_slight_jitter_b3ab9822' };
    const slow = await renderRow({ ...jitter, effectSpeed: 20 }, 0.21);
    const fast = await renderRow({ ...jitter, effectSpeed: 95 }, 0.21);
    if (!slow.some((v, i) => v !== fast[i]))
      throw Error('Slight Jitter speed did not change its trajectory');
    pass.dispose();
    return { count: tested.length, moving, wobble: !!wobble };
  }, wobble);
  expect(result.count).toBeGreaterThan(20);
  expect(result.moving).toBeGreaterThan(0);
  console.log('Single-edge renders at 60% and 100% strength:', result);
} finally {
  await browser?.close();
  await server.close();
}
