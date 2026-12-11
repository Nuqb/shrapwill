import fs from 'node:fs';
import path from 'node:path';
import {
  read,
  decoded,
  parameters,
  deferGlobalInitializers,
  installation,
} from './source-resources.mjs';
import { writeBlobSync } from './source-pack/store.mjs';
import { downloadFolder } from './source-paths.mjs';

import { describeDefinition, buildGuidIndex } from './source-script/guid-index.mjs';
import { translateDefinition } from './source-script/translate.mjs';
import { recipeEntry } from './source-script/pack-entry.mjs';
import { videoFrameCount } from './source-script/media.mjs';
import { runnable } from './source-script/coverage.mjs';
import { materialProgram, regionShader, textMaterialShader } from './text-material-shaders.mjs';
import { boundedTitleProgram, usesTitleBounds } from './text-bounds-shaders.mjs';
import { bounceShader, usesBounce } from './text-bounce-shaders.mjs';
import { lineWipe } from './text-line-shaders.mjs';
import { queueOrGlow } from './text-queue-glow.mjs';

async function scripted(def, index, root) {
  const resolve = (row) => row && describeDefinition(row.dir, path.join(row.dir, row.conf));
  const entry = resolve(def);
  if (!entry?.script) return;
  let translated;
  try {
    translated = translateDefinition(entry, {
      index: { get: (id) => resolve(index.get(id)) },
      sceneInputs: 1,
      frameCount: videoFrameCount,
    });
  } catch (error) {
    if (!error.reason) throw error;
    return;
  }
  const directory = path.dirname(def.dir);
  const pack = {
    entry,
    directory,
    manifest: 'effects',
    sceneInputs: 1,
    source: `Download/${downloadFolder}/filter/${path.basename(directory)}`,
  };
  const result = await recipeEntry(pack, translated, { root });
  if (!runnable(result)) return;
  return {
    ...result,
    kind: 'text_fx_' + entry.guid.replaceAll('-', '').toLowerCase(),
    family: 'title-animation',
    utility: true,
  };
}
export function textShaderIndex(downloads) {
  const local = buildGuidIndex({
    roots: [
      { directory: path.join(installation, 'resources/wfx_effect'), depth: 5 },
      ...['overlay', 'resFilterNew', 'videoeffects'].map((folder) => ({
        directory: path.join(downloads, folder),
        depth: 4,
      })),
    ],
  });
  const index = new Map(
    [...local].map(([id, d]) => [id, { dir: d.directory, conf: path.basename(d.conf) }]),
  );
  const root = path.join(downloads, 'filter');
  for (const folder of fs.readdirSync(root)) {
    const dir = path.join(root, folder, 'Data');
    const xmlFile = path.join(dir, 'filter.xml');
    if (!fs.existsSync(xmlFile)) continue;
    const xml = read(xmlFile),
      conf = xml.match(/<ConfigFile>([^<]+)<\/ConfigFile>/i)?.[1];
    const guid = xml.match(/<GUID>\s*([^<]+?)\s*<\/GUID>/i)?.[1]?.toUpperCase();
    if (!guid || !conf || path.basename(conf) !== conf) continue;
    if (fs.existsSync(path.join(dir, conf))) index.set(guid, { dir, conf });
    else {
      const match = fs
        .readdirSync(dir)
        .filter((n) => n.toLowerCase().endsWith('.conf'))
        .find((n) => describeDefinition(dir, path.join(dir, n))?.guid === guid);
      if (match) index.set(guid, { dir, conf: match });
    }
  }
  return index;
}
export async function textShader(effect, index, root) {
  const guid = effect?.id?.toUpperCase();
  const def = index.get(guid);
  if (!def || effect.paramMapList?.length) return;
  const file = path.join(def.dir, def.conf);
  if (!fs.existsSync(file)) return;
  const config = JSON.parse(read(file));
  for (const param of config.PARAMS ?? []) {
    const value = effect.paramList?.find((p) => p.name === param.NAME)?.fxParam;
    if (value?.valid !== false && Number.isFinite(value?.unValue)) param.DEFAULT = value.unValue;
  }
  if (config.OPENGL_EFFECT) {
    if (guid === 'A674CF0E-03FC-4AC1-8205-31EB4791B3DD')
      return lineWipe(config, decoded(path.join(def.dir, config.OPENGL)));
    if (
      ['A960E49F-54B3-4EBB-88CC-9518091BCE8B', '870FA35B-A20E-48D5-A335-8AC36CB559E0'].includes(
        guid,
      )
    ) {
      const fragment = decoded(path.join(def.dir, config.OPENGL))
        .replace(/customize_in[^;]+;/g, '')
        .replace(/TransTc\(vPos\*0\.5\+0\.5\)/g, 'vec2(tc.x,1.-tc.y)')
        .replace(/(vec4 FUNCNAME\(vec2 tc\)\s*\{)/, '$1\nvec2 vPos=vec2(tc.x*2.-1.,1.-tc.y*2.);')
        .replace(/INPUT1\(tcDis\)/g, 'INPUT1(fract(tcDis))')
        .replace(/PREFIX\(Process\)/g, 'clamp(u_global_time/max(u_total_time,.0001),0.,1.)');
      const noise = writeBlobSync(path.join(def.dir, config.TEXTURES[0].FILE), 'png', { root });
      return {
        kind: 'text_fx_' + guid.replaceAll('-', '').toLowerCase(),
        family: 'title-animation',
        utility: true,
        name: config.NAME,
        status: 'shader',
        sceneInputs: 1,
        textures: [{ files: [noise] }],
        preamble: '',
        body: fragment,
      };
    }
    if (usesBounce(guid)) return bounceShader(config, decoded(path.join(def.dir, config.OPENGL)));
    if (usesTitleBounds(guid, config.NAME))
      return boundedTitleProgram(config, decoded(path.join(def.dir, config.OPENGL)));
    // The Slide Left host computes a local offset but never sets the shader parameter.
    // Its registered default (0.5) remains active throughout the original program.
    if (guid === '3A2E1AC4-27E2-4278-B1E4-72DA1F73536A') {
      return {
        kind: 'text_fx_' + guid.replaceAll('-', '').toLowerCase(),
        name: config.NAME,
        family: 'title-animation',
        utility: true,
        status: 'shader',
        sceneInputs: 1,
        textures: [],
        preamble:
          '#define param_iPro clamp(u_global_time/max(u_total_time,0.0001),0.,1.)\n#define param_slideOffset 0.5',
        body: decoded(path.join(def.dir, config.OPENGL)),
      };
    }
    const script = decoded(path.join(def.dir, config.OPENGL_EFFECT));
    const glyphProgram = queueOrGlow(config, script);
    if (glyphProgram) return glyphProgram;
    const mode = materialProgram(script);
    return mode ? textMaterialShader(def, config, mode, root) : scripted(def, index, root);
  }
  if (config.OPENGL_VERTEX || !config.OPENGL) return;
  const { body } = deferGlobalInitializers(
    decoded(path.join(def.dir, path.basename(config.OPENGL))),
  );
  if (guid === '7DD640A1-44C0-4F8F-9129-24DB9BE20B20') return regionShader(config, body);
  const { preamble, defaults } = parameters(config);
  const allowed = new Set([
    ...Object.keys(defaults),
    'global_time',
    'total_time',
    'frame_rate',
    'total_len',
    'current_pos',
  ]);
  const code = body.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  if ([...code.matchAll(/PREFIX\(\s*(\w+)\s*\)/g)].some((m) => !allowed.has(m[1]))) return;
  if (/\bAUDIO_INPUT\s*\(/.test(code)) return;
  const slots = [...code.matchAll(/\bINPUT([2-9])\s*\(/g)].map((m) => Number(m[1]) - 1);
  const textures = [];
  const inputs = [0];
  for (let slot = 0; slot < Math.max(0, ...slots); slot++) {
    const texture = config.TEXTURES?.[slot];
    if (texture?.TYPE !== 'image' || !/\.(png|jpe?g)$/i.test(texture.FILE)) return;
    const file = path.join(def.dir, path.basename(texture.FILE));
    if (!fs.existsSync(file)) return;
    textures.push({ files: [writeBlobSync(file, path.extname(file), { root })] });
    inputs.push(2 + slot);
  }
  return {
    kind: 'text_fx_' + guid.replaceAll('-', '').toLowerCase(),
    name: config.NAME ?? effect.display,
    status: 'shader',
    family: 'title-animation',
    utility: true,
    body,
    preamble,
    textures,
    ...(textures.length ? { passes: [{ body: preamble + '\n' + body, inputs }] } : {}),
    sceneInputs: 1,
  };
}
