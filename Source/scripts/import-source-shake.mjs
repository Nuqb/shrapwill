// Refresh the Shake shelf from the source editor's complete cached English category.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  decoded,
  downloads,
  installation,
  parameters,
  read,
  deferGlobalInitializers,
} from './source-resources.mjs';
import { packRoot, readManifest, upsertManifest } from './source-pack/index.mjs';
import { downloadFolder } from './source-paths.mjs';
import { buildGuidIndex, describeDefinition, loadGuidIndex } from './source-script/guid-index.mjs';
import { indexCache, classifyPack } from './source-script/dry-run.mjs';
import { recipeEntry } from './source-script/pack-entry.mjs';
import { loadDefinition, textureGroups } from './source-script/definitions.mjs';
import { parseScript } from './source-script/parser.mjs';

const root = packRoot();
const source = path.resolve(import.meta.dirname, '..');
const bundled = JSON.parse(
  read(path.join(source, 'src/features/preview/ported/effects-manifest.json')),
);
const installed = readManifest('effects', { root }).entries;

function shakeResources() {
  const db = new DatabaseSync(path.resolve(downloads, '../../resInfo.db'), { readOnly: true });
  try {
    const pages = db
      .prepare(
        "SELECT pageInfo_json FROM resourcePageInfos WHERE pageInfo_key GLOB 'en_Cache_Id_546_effect_Shake_en_PageIndex_*_supportClient_'",
      )
      .all()
      .map((row) => JSON.parse(row.pageInfo_json))
      .sort((a, b) => a.pagination.current_page - b.pagination.current_page);
    const resources = pages.flatMap((page) => page.list);
    if (!resources.length || new Set(resources.map((r) => r.id)).size !== pages[0].pagination.total)
      throw Error(
        'Open the entire Shake category in the source editor before refreshing its membership.',
      );
    return resources;
  } finally {
    db.close();
  }
}

function directRecipe(entry, name) {
  const params = parameters(entry.config);
  let body = deferGlobalInitializers(decoded(entry.shader)).body;
  if (name === 'Swing Up') {
    // Expand the four Bernstein terms directly. Dynamic array indexing in
    // the original cubic triggers an invalid-bytecode error in D3D11.
    body = body
      .replace(
        /(vec2 bezier\([^)]*\)\s*\{)[\s\S]*?\n\}/,
        '$1\nfloat u = 1.0 - t;\nreturn u*u*u*p1 + 3.0*u*u*t*p2 + 3.0*u*t*t*p3 + t*t*t*p4;\n}',
      )
      .replace(/\bfinal\b/g, 'finalPosition')
      .replace(/pow\(progress - 0\.5, 2\.0\)/g, '((progress - 0.5) * (progress - 0.5))');
  }
  const textures = textureGroups(entry.config, entry.directory).map((group) => ({
    group,
    timing: {},
  }));
  return {
    textures,
    passes: [
      { body: params.preamble + '\n' + body, inputs: [0, ...textures.map((_, i) => i + 2)] },
    ],
  };
}

function handheldRecipe(entry) {
  const script = decoded(entry.script);
  const math = script
    .slice(script.indexOf('float mainWave'), script.indexOf('int Running'))
    .replace(/mat4 applyMatrix/, 'vec4 handheldMotion')
    .replace(/SetFloatParam\("[^"]+",[^;]+;/g, '')
    .replace(/return matrix\([^;]+;/, 'return vec4(-dXR / 100.0, -dYR / 100.0, scaleR, dWR);');
  const shader = decoded(entry.shader)
    .replace(
      'mat4 m = PREFIX(matrix);',
      'vec4 motion = handheldMotion(iResolution.x,iResolution.y,iResolution.x,iResolution.y,u_global_time*u_frame_rate);',
    )
    .replace('PREFIX(rotate)', 'motion.w')
    .replace('PREFIX(scale_)', 'motion.z')
    .replace('(m * vec4(uv, 0.0, 1.0)).xy', 'uv + motion.xy');
  return {
    textures: [],
    passes: [{ inputs: [0], body: [parameters(entry.config).preamble, math, shader].join('\n') }],
  };
}

function translate(pack, index, name) {
  const { entry } = pack;
  if (!entry.script) return directRecipe(entry, name);
  if (name === 'Handheld Camera Movement') return handheldRecipe(entry);
  if (['Bounce Camera Movement', 'Rotational Rebound'].includes(name)) {
    // Exact positive-period wrap with the host's inclusive right endpoint.
    const script = decoded(entry.script).replace(
      /while\s*\(currentTime > totalTime\*speed\)\s*\{[^}]+\}/,
      'if(currentTime > totalTime*speed) currentTime -= (ceil(currentTime/(totalTime*speed))-1.0)*totalTime*speed;',
    );
    loadDefinition(entry).program = parseScript(script);
  }
  const { result, status } = classifyPack(pack, index);
  if (!result) throw Error(name + ' — ' + status);
  return result;
}

const shelf = [];
const additions = [];
let index;
for (const resource of shakeResources()) {
  const name = resource.titles?.en || resource.slug;
  shelf.push(name);
  if (
    bundled.some(
      (e) => e.name === name && e.family === 'effect' && e.status === 'shader' && !e.legacy,
    )
  )
    continue;
  const directory = path.join(downloads, 'filter', '3_' + resource.slug);
  const pack = {
    directory,
    source: `Download/${downloadFolder}/filter/3_${resource.slug}`,
    manifest: 'effects',
    sceneInputs: 1,
  };
  if (
    !process.argv.slice(2).includes(name) &&
    installed.some((e) => e.name === name && e.pack === pack.source && e.status === 'shader')
  )
    continue;
  const data = path.join(directory, 'Data');
  const conf = read(path.join(data, 'filter.xml')).match(
    /<ConfigFile>\s*([^<]+?)\s*<\/ConfigFile>/,
  )[1];
  pack.entry = describeDefinition(data, path.join(data, conf));
  if (pack.entry.script)
    index ??= new Map([
      ...loadGuidIndex({ cacheFile: indexCache }),
      ...buildGuidIndex({
        roots: [{ directory: path.join(installation, 'resources/wfx_effect'), depth: 5 }],
      }),
    ]);
  const recipe = translate(pack, index, name);
  const effect = await recipeEntry(pack, recipe, { root });
  additions.push({ ...effect, name, category: 'Shake' });
  console.log(name, recipe.passes.length + ' passes');
}
upsertManifest('effects', additions, { root });
fs.writeFileSync(
  path.join(source, 'src/features/library/catalog/shake-effects.json'),
  JSON.stringify(shelf, null, 2) + '\n',
);
console.log(shelf.length + ' Shake presets, ' + additions.length + ' recipes imported.');
