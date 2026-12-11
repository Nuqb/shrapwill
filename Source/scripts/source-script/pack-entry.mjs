// Builds content-pack manifest entries for translated (or unavailable) scripted packs.
// Media and original definition files are stored as {sha256, ext} blobs in the pack.
import path from 'node:path';
import { createHash } from 'node:crypto';
import { displayName, metadata } from '../source-resources.mjs';
import { writeBlob } from '../source-pack/store.mjs';
import { packStore } from '../source-pack-media.mjs';
import { motionTiming } from './catalog.mjs';

const families = { effects: 'effect', transitions: 'transition', motions: 'motion' };

export function entryKind(pack) {
  const slug = path
    .basename(pack.directory)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const key = createHash('sha256').update(pack.source).digest('hex');
  return `fx_script_${slug}_${key.slice(0, 8)}`;
}

const blob = (file, root) => writeBlob(file, path.extname(file), { root });

/** Runtime features beyond the shipped recipe hosts that an entry depends on. */
function requirements(recipe) {
  const needs = new Set();
  if (recipe.analysis && recipe.analysis !== 'incoming-person')
    needs.add(`analysis:${recipe.analysis}`);
  for (const group of recipe.textures) {
    if (group.timing === 'fps') needs.add('texture-timing:fps');
    if (group.timing === 'expression') needs.add('texture-timing:expression');
    if (group.timing === 'progress' && group.span !== undefined)
      needs.add('texture-timing:progress-span');
    if (group.frame !== undefined && group.format === 'video')
      needs.add('texture-timing:video-frame');
  }
  return [...needs].sort();
}

/** One recipe texture group: a fixed frame, a timed sequence, a video, or the person mask. */
async function textureGroup(texture, { root, store }) {
  if (texture.personMask) return { files: [], format: 'person-mask', width: 192, height: 192 };
  const { group, timing } = texture;
  const timingFields = {};
  if (timing.timing === 'expression')
    Object.assign(timingFields, { timing: 'expression', expression: timing.expression });
  if (timing.timing === 'fps')
    Object.assign(timingFields, { timing: 'fps', fps: timing.fps, loop: timing.loop });
  if (timing.timing === 'progress' && timing.span !== undefined) {
    const count = group.video ? undefined : group.files.length;
    if (timing.span !== count)
      Object.assign(timingFields, { timing: 'progress', span: timing.span });
  }
  if (group.video) {
    const video = store.video(group.files[0]);
    return {
      ...video,
      ...timingFields,
      ...(timing.frame !== undefined ? { frame: timing.frame } : {}),
    };
  }
  if (timing.frame !== undefined) return { files: [await blob(group.files[timing.frame], root)] };
  const files = [];
  for (const file of group.files) files.push(await blob(file, root));
  return { files, ...timingFields };
}

async function sources(pack, root) {
  const { entry } = pack;
  const roles = [
    ['script', entry.script],
    ['configuration', entry.conf],
    ['program', entry.shader],
  ].filter(([, file]) => file);
  const result = [];
  for (const [role, file] of roles) result.push({ role, ...(await blob(file, root)) });
  return result;
}

function baseEntry(pack) {
  const info = metadata(pack.directory);
  return {
    kind: entryKind(pack),
    name: displayName(info.name),
    category: info.category,
    family: families[pack.manifest],
    sceneInputs: pack.sceneInputs,
    sourceType: 'script-graph',
    pack: pack.source,
    ...(pack.manifest === 'motions' ? { motion: motionTiming(pack.directory) } : {}),
    aliasOf: '',
    legacy: false,
  };
}

/** A visibly unavailable entry that records why the item is not offered. */
export function unavailableEntry(pack, reason) {
  return { ...baseEntry(pack), status: reason, passes: [], textures: [] };
}

/** A complete recipe entry; writes its blobs into the pack. */
export async function recipeEntry(pack, recipe, { root }) {
  const store = packStore(root);
  const textures = [];
  for (const texture of recipe.textures)
    textures.push(await textureGroup(texture, { root, store }));
  const result = {
    ...baseEntry(pack),
    status: 'shader',
    params: ['global_time', 'total_time'],
    defaults: {},
    preamble: '',
    body: recipe.passes.at(-1).body,
    passes: recipe.passes,
    textures,
    sources: await sources(pack, root),
    adaptations: [
      'translated the original host script into bounded local GPU stages',
      'fixed configuration parameters to their defaults',
      ...(recipe.desktopChannelOrder
        ? ['reproduced the original desktop B,G,R,A channel order the shaders assume']
        : []),
    ],
  };
  if (recipe.analysis) result.analysis = recipe.analysis;
  const needs = requirements({ ...recipe, textures });
  if (needs.length) result.requires = needs;
  return result;
}
