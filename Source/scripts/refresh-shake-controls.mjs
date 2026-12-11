// Recompile the installed Shake recipes with their exposed controls as shader inputs.
// Older app versions continue to read the pack's original passes.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { downloads, installation, read, decoded } from './source-resources.mjs';
import { packRoot, readManifest, upsertManifest } from './source-pack/index.mjs';
import { buildGuidIndex, describeDefinition } from './source-script/guid-index.mjs';
import { loadDefinition } from './source-script/definitions.mjs';
import { translateDefinition } from './source-script/translate.mjs';
import { videoFrameCount } from './source-script/media.mjs';
import { parseScript } from './source-script/parser.mjs';
import { uniform, select, binary, float, convert } from './source-script/ir.mjs';
import { indexCache } from './source-script/dry-run.mjs';

const root = packRoot(),
  source = path.resolve(import.meta.dirname, '..');
const json = (p) => JSON.parse(read(path.join(source, p)));
const shelf = json('src/features/library/catalog/shake-effects.json');
const manifest = 'src/features/preview/ported/effects-manifest.json';
const bundled = json(manifest);
const inventory = json('docs/imported-effects-inventory.json');
const pack = readManifest('effects', { root }).entries;
const folders = new Map(
  JSON.parse(read(indexCache)).map(([guid, dir, conf]) => [guid, [dir, conf]]),
);
const installed = buildGuidIndex({
  roots: [{ directory: path.join(installation, 'resources/wfx_effect'), depth: 5 }],
});
const index = {
  get(guid) {
    if (installed.has(guid)) return installed.get(guid);
    const location = folders.get(guid);
    if (location && fs.existsSync(location[1])) return describeDefinition(...location);
  },
};
const names = { Speed: 'hostSpeed', Strength: 'hostPower', Gradual: 'hostGradual' };

function parameters(config) {
  const controls = [],
    knobs = [],
    bindings = new Map(),
    expressions = new Map(),
    defaults = {};
  for (const p of config.PARAMS ?? []) {
    if (
      !['int', 'float', 'double'].includes(p.TYPE) ||
      p.UIType === 'NoShow' ||
      ![p.DEFAULT, p.MIN, p.MAX].every(Number.isFinite) ||
      p.MIN >= p.MAX ||
      p.DEFAULT < p.MIN ||
      p.DEFAULT > p.MAX
    )
      continue;
    const special = names[p.NAME] && p.MIN === 0 && p.MAX === 100;
    if (!special && knobs.length === 8) continue;
    const channel = special ? names[p.NAME] : 'hostKnobs[' + knobs.length + ']';
    const type = p.TYPE === 'int' ? 'int' : 'float';
    const value =
      '(' +
      channel +
      ' < ' +
      (special ? '0.0' : '-1.e19') +
      ' ? ' +
      type +
      '(' +
      p.DEFAULT +
      ') : ' +
      type +
      '(clamp(' +
      channel +
      ',float(' +
      p.MIN +
      '),float(' +
      p.MAX +
      '))))';
    expressions.set(p.NAME, value);
    bindings.set(
      p.NAME,
      special && p.NAME === 'Speed'
        ? convert(
            select(
              binary('<', uniform('hostSpeed'), float(0)),
              float(p.DEFAULT),
              uniform('hostSpeed'),
            ),
            type,
          )
        : uniform(value, type),
    );
    defaults[p.NAME] = p.DEFAULT;
    if (special) controls.push(p.NAME);
    else
      knobs.push({
        name: p.NAME,
        min: p.MIN,
        max: p.MAX,
        value: p.DEFAULT,
        step: type === 'int' || p.MAX - p.MIN >= 100 ? 1 : 0.01,
      });
  }
  return { controls, knobs, bindings, expressions, defaults };
}

function configure(entry, folder) {
  const dir = path.join(downloads, folder.startsWith('4_') ? 'overlay' : 'filter', folder, 'Data');
  const conf = read(path.join(dir, 'filter.xml')).match(
    /<ConfigFile>\s*([^<]+?)\s*<\/ConfigFile>/i,
  )?.[1];
  if (!conf) throw Error('missing configuration');
  const def = describeDefinition(dir, path.join(dir, conf));
  const schema = parameters(def.config);
  let passes, editableTextures;
  if (!def.script || entry.name === 'Handheld Camera Movement') {
    passes = (entry.passes ?? [{ body: entry.preamble + '\n' + entry.body, inputs: [0] }]).map(
      (p) => {
        let body = p.body;
        for (const [name, value] of schema.expressions) {
          body = body.replace(
            new RegExp('^(#define param_' + name + ' )[-\\d.]+$', 'gm'),
            '$1' + value,
          );
        }
        return { ...p, body };
      },
    );
  } else if (entry.name === 'Spin in Circles') {
    passes = entry.passes.map((p) => ({
      ...p,
      body: p.body.replaceAll(
        '(floor(u_total_time*u_frame_rate+0.5))*0.25',
        '(floor(u_total_time*u_frame_rate+0.5))*(1.05-(hostSpeed<0.?80.:hostSpeed)*0.01)',
      ),
    }));
  } else {
    if (
      ['Bounce Camera Movement', 'Rotational Rebound', 'Fast Panning Shot'].includes(entry.name)
    ) {
      const script = decoded(def.script).replace(
        /while\s*\(currentTime > totalTime\*speed\)\s*\{[^}]+\}/,
        'if(currentTime > totalTime*speed) currentTime -= (ceil(currentTime/(totalTime*speed))-1.0)*totalTime*speed;',
      );
      loadDefinition(def).program = parseScript(script);
    }
    const result = translateDefinition(def, {
      index,
      sceneInputs: 1,
      frameCount: videoFrameCount,
      parameterBindings: schema.bindings,
    });
    if (result.textures.length !== entry.textures.length) throw Error('texture inputs changed');
    passes = result.passes;
    if (
      result.textures.some(
        (t) => t.timing?.expression && JSON.stringify(t.timing.expression).includes('"hostSpeed"'),
      )
    ) {
      editableTextures = result.textures.map((tex, i) => ({ ...entry.textures[i], ...tex.timing }));
    }
  }
  return {
    ...entry,
    controls: schema.controls,
    knobs: schema.knobs,
    defaults: { ...entry.defaults, ...schema.defaults },
    editablePasses: passes,
    ...(editableTextures ? { editableTextures } : {}),
  };
}

const candidates = [];
for (const name of shelf) {
  const primary = bundled.find(
    (e) =>
      e.name === name && e.family === 'effect' && e.status === 'shader' && !e.legacy && !e.aliasOf,
  );
  const entry = primary ?? pack.find((e) => e.name === name && e.status === 'shader');
  if (!entry || entry.controls?.length || entry.knobs?.length) continue;
  const folder = primary
    ? inventory.find((e) => e.kind === entry.kind && ['effects', 'overlays'].includes(e.group))
        ?.source
    : path.basename(entry.pack);
  if (!folder) continue;
  try {
    candidates.push({ entry: configure(entry, folder), primary });
  } catch (error) {
    console.log(name + ' — ' + error.message);
  }
}
const server = await createServer({
  server: { host: '127.0.0.1', port: 5184, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0] + 'src/types.ts', { waitUntil: 'commit' });
  const ready = [];
  for (const { entry, primary } of candidates) {
    const error = await page.evaluate(async (passes) => {
      const { fragmentSource } = await import('/src/features/preview/ported/registry.ts');
      const gl = (window.testGL ??= document.createElement('canvas').getContext('webgl2'));
      for (const pass of passes) {
        const shader = gl.createShader(gl.FRAGMENT_SHADER);
        gl.shaderSource(shader, fragmentSource(pass.body));
        gl.compileShader(shader);
        const log = gl.getShaderParameter(shader, gl.COMPILE_STATUS)
          ? ''
          : gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        if (log) return log;
      }
    }, entry.editablePasses);
    if (error) {
      console.log(entry.name + ' — ' + error.slice(0, 250));
      continue;
    }
    if (primary) {
      const { editablePasses, ...settings } = entry;
      Object.assign(primary, settings, { passes: editablePasses });
    } else ready.push(entry);
    console.log(
      entry.name,
      entry.controls,
      entry.knobs.map((k) => k.name),
    );
  }
  if (process.argv.includes('--apply')) {
    if (ready.length) upsertManifest('effects', ready, { root });
    fs.writeFileSync(path.join(source, manifest), JSON.stringify(bundled, null, 2) + '\n');
  }
} finally {
  await browser?.close();
  await server.close();
}
