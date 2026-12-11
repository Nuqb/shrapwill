import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { downloads } from './source-resources.mjs';
import { resourceInfo, slug, textAnimation, textPreviewFile } from './source-motion-media.mjs';
import {
  packRoot,
  readManifest,
  writeBlobSync,
  writeManifest,
  upsertManifest,
} from './source-pack/store.mjs';

import { textShader, textShaderIndex } from './text-animation-shaders.mjs';
import { installedTextTransitions, textTransition } from './text-transition-shaders.mjs';
import { nativeTitleShader } from './text-native-shaders.mjs';
import { referenceProgram } from './text-reference-shaders.mjs';
import { textCursor, builtinCursor } from './text-cursor-media.mjs';
import { textAnimationShelves, uncategorizedShelf } from './text-animation-shelves.mjs';
import { supportedAnimation } from './source-titles/layer-common.mjs';
const root = packRoot(process.argv[2]);
const source = path.join(downloads, 'resTextAnimation');
const shelfRanks = textAnimationShelves(downloads);
const shelves = {
  in: ['Fade&Blur', 'Zoom', 'Typing', 'Particle Light'],
  out: ['Fade&Blur', 'Slide', 'Typing', 'Particle Light'],
  loop: ['Motion', 'VFX'],
};
const shaderIndex = textShaderIndex(downloads);
const transitionIndex = installedTextTransitions();
const shaders = new Map();
const stats = {};
const ids = new Set();

async function importPreset(folder) {
  const directory = path.join(source, folder);
  const info = resourceInfo(directory);
  const direction =
    folder.match(/_(in|out|loop)_/i)?.[1]?.toLowerCase() ??
    { 2701: 'in', 2702: 'out', 2703: 'loop' }[info.element_sub_type];
  if (!direction) throw Error('Unknown direction for ' + folder);
  const categories = [
    ...new Set(
      (info.categories ?? [])
        .filter(
          (c) =>
            c.slug?.toLowerCase().startsWith('text_animationv15_' + direction + '_') &&
            shelves[direction].includes(c.name),
        )
        .map((c) => c.name),
    ),
  ];
  const activeShelfIds = {
    in: {
      853230: 'Fade&Blur',
      873702: 'Zoom',
      873698: 'Typing',
      873694: 'Particle Light',
      648638: 'Motion & Path',
      648834: 'Build',
      648838: 'Stylized',
      709446: 'Mask & Reveal',
      810042: 'Fluent',
    },
    out: { 648890: 'Fade&Blur', 669510: 'Slide', 1045002: 'Typing', 709790: 'Particle Light' },
    loop: { 810046: 'Motion', 709450: 'VFX' },
  };
  const ranks = Object.fromEntries(
    Object.entries(shelfRanks.get(info.id) ?? {})
      .filter(([id]) => activeShelfIds[direction][id])
      .map(([id, rank]) => [activeShelfIds[direction][id], rank]),
  );
  for (const name of Object.keys(ranks)) if (!categories.includes(name)) categories.push(name);
  if (!categories.length) {
    for (const c of info.categories ?? []) {
      if (
        c.slug?.toLowerCase().startsWith('text_animationv15_' + direction + '_') &&
        c.name &&
        c.name.toLowerCase() !== 'trending' &&
        !categories.includes(c.name)
      )
        categories.push(c.name);
    }
  }
  if (!categories.length && uncategorizedShelf.has(folder))
    categories.push(uncategorizedShelf.get(folder));
  let entry;
  try {
    entry = textAnimation(directory).entry;
  } catch {
    entry = {
      id: 'motion:text:' + slug(directory, info),
      name: info.titles?.en || info.slug,
      titles: true,
      curves: {},
      unavailable: 'This animation program is unavailable.',
    };
  }
  const dataDir = path.join(directory, 'Data');
  const jsonFile =
    fs.readdirSync(dataDir).find((n) => /^data\.json$/i.test(n)) ??
    fs.readdirSync(dataDir).find((n) => /\.json$/i.test(n));
  const design =
    jsonFile &&
    JSON.parse(fs.readFileSync(path.join(dataDir, jsonFile), 'utf8').replace(/^\uFEFF/, ''));
  const anim = design?.animation;
  const effects = design?.effectChain?.effectList;
  const animator =
    anim?.type === 3
      ? anim.name
      : (anim?.stringParam ?? (effects?.length === 1 ? effects[0].id : undefined));
  if (direction !== 'loop' && supportedAnimation(animator)) {
    entry.animator = animator;
    delete entry.unavailable;
  }
  if (animator === '0CAA397E-6EB2-4e51-9DF7-B7DDB338EB22') {
    entry.duration = 1;
    entry.curves = {
      Opacity: [
        { time: 0, value: direction === 'in' ? 0 : 100 },
        { time: 1, value: direction === 'in' ? 100 : 0 },
      ],
    };
    delete entry.unavailable;
  }
  const cursor =
    effects?.length === 1
      ? textCursor(effects[0], shaderIndex, root, direction)
      : builtinCursor(anim, source, root, direction);
  if (cursor) {
    entry.cursor = cursor;
    entry.animator = 'cursor:' + entry.id;
    delete entry.unavailable;
  }
  let shader =
    effects?.length === 1
      ? await textShader(effects[0], shaderIndex, root)
      : (textTransition(anim, direction, transitionIndex) ?? nativeTitleShader(anim, direction));
  if (!shader && entry.unavailable)
    shader = referenceProgram({ folder, direction, effects, design, index: shaderIndex, root });
  if (shader && entry.unavailable) {
    if (effects?.[0]?.paramList?.length)
      shader.kind =
        'text_variant_' + createHash('sha256').update(folder).digest('hex').slice(0, 24);
    shaders.set(shader.kind, shader);
    entry.shaderKind = shader.kind;
    delete entry.unavailable;
  }
  if (ids.has(entry.id)) throw Error('Duplicate preset ' + entry.id);
  ids.add(entry.id);
  const blob = (name, ext) => {
    if (!name) return;
    const file = path.join(directory, name);
    return fs.existsSync(file) ? writeBlobSync(file, ext, { root }) : undefined;
  };
  const key = direction + (entry.unavailable ? ' unavailable' : ' playable');
  stats[key] = (stats[key] ?? 0) + 1;
  return {
    ...entry,
    scene: 'animation_scene_' + direction,
    categories,
    ranks,
    unavailable: entry.unavailable ? 'The renderer for this preset is unavailable.' : undefined,
    cover: blob('thumbnail.png', 'png'),
    preview: blob(textPreviewFile(directory), 'mp4'),
  };
}
const presets = [];
const downloadsFolders = fs
  .readdirSync(source, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);
const selectedFolders = process.argv.slice(3);
for (const folder of selectedFolders) {
  if (!downloadsFolders.includes(folder)) throw Error('Unknown downloaded preset ' + folder);
}
for (const folder of selectedFolders.length ? selectedFolders : downloadsFolders) {
  presets.push(await importPreset(folder));
}
const retained = readManifest('motions', { root }).entries.filter((e) => !ids.has(e.id));
upsertManifest('effects', [...shaders.values()], { root });
writeManifest('motions', [...retained, ...presets], { root });
console.log({ count: presets.length, videos: presets.filter((p) => p.preview).length, ...stats });
