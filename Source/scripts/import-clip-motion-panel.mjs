// Lists every downloaded clip motion (In, Out and Combo) in the content pack's motions
// manifest, so the clip Animation tab shows the same set as the original editor.
//
//   node scripts/import-clip-motion-panel.mjs [<pack root>]
//
// Run after import-source-motion-media.mjs (keyframe motions) and
// source-script/import.mjs (shader programs). Each pack becomes one entry:
// - a keyframe motion keeps its curves;
// - a translated shader program is linked with `shaderKind`;
// - anything else is listed with an `unavailable` reason.
// Every entry gets the pack's cover and preview video. Downloads are only read.
import fs from 'node:fs';
import path from 'node:path';
import { downloads } from './source-resources.mjs';
import { display, resourceInfo, slug } from './source-motion-media.mjs';
import { motionTiming } from './source-script/catalog.mjs';
import { missingFeatures } from './source-script/coverage.mjs';
import { packRoot, readManifest, writeBlobSync, writeManifest } from './source-pack/store.mjs';

const labels = { in: 'In', out: 'Out', combo: 'Combo' };

/** Why a pack's program cannot run, in words for the inspector tooltip. */
export function unavailableReason(program) {
  if (!program) return 'This animation could not be converted.';
  const status = String(program.status ?? '');
  if (status === 'shader') {
    const missing = missingFeatures(program.requires);
    return `Needs a rendering feature that is not available yet (${missing.join(', ')}).`;
  }
  if (status.startsWith('requires-host-api:'))
    return `Uses an original editor function that is not available yet (${status.slice(18)}).`;
  if (status.startsWith('requires-parameters:'))
    return 'Needs layout data from the original editor that is not available yet.';
  if (status.startsWith('failed-verification'))
    return 'The converted program draws nothing, so it is turned off.';
  return 'Uses a script feature that is not available yet.';
}

/** Program entries of the motions manifest, keyed by download folder name. */
export function programsByFolder(entries) {
  const programs = new Map();
  for (const entry of entries) {
    if (typeof entry.kind !== 'string' || typeof entry.pack !== 'string') continue;
    if (!entry.pack.includes('/resClipMotion/')) continue;
    const folder = path.posix.basename(entry.pack);
    const previous = programs.get(folder);
    // Prefer the current runnable translation over legacy or failed ones.
    const score = (e) => (e.status === 'shader' ? 2 : 0) + (e.legacy ? 0 : 1);
    if (!previous || score(entry) > score(previous)) programs.set(folder, entry);
  }
  return programs;
}

/** One manifest entry for a downloaded clip-motion pack. */
export function clipMotionEntry({ directory, info, timing, curve, program }) {
  const { name } = display(directory, info);
  const base = {
    id: curve?.id ?? `motion:clip:${slug(directory, info)}`,
    name: curve?.name ?? name,
    scene: `animation_scene_${timing}`,
    category: labels[timing],
    titles: false,
    animation: null,
    source: { pack: path.basename(directory) },
  };
  if (curve) return { ...curve, ...base };
  const runs = program?.status === 'shader' && !missingFeatures(program.requires).length;
  return {
    ...base,
    duration: 1,
    curves: {},
    ...(runs ? { shaderKind: program.kind } : { unavailable: unavailableReason(program) }),
  };
}

async function main() {
  const root = packRoot(process.argv[2]);
  const source = path.join(downloads, 'resClipMotion');
  const manifest = readManifest('motions', { root }).entries;
  const programs = programsByFolder(manifest);
  const curves = new Map(
    manifest
      .filter((e) => typeof e.id === 'string' && e.id.startsWith('motion:clip:'))
      .filter((e) => Object.keys(e.curves ?? {}).length && !e.shaderKind && !e.unavailable)
      .map((e) => [e.source?.pack, e]),
  );
  const entries = [];
  const stats = {};
  for (const folder of fs.readdirSync(source).sort()) {
    const directory = path.join(source, folder);
    if (!fs.statSync(directory).isDirectory()) continue;
    const info = resourceInfo(directory);
    const timing = motionTiming(directory);
    const entry = clipMotionEntry({
      directory,
      info,
      timing,
      curve: curves.get(folder),
      program: programs.get(folder),
    });
    const blob = (name, ext) => {
      const file = path.join(directory, name);
      return fs.existsSync(file) ? writeBlobSync(file, ext, { root }) : undefined;
    };
    entry.cover = blob('thumbnail.png', 'png');
    entry.preview = blob('previewVideo.mp4', 'mp4');
    const how = entry.unavailable ? 'unavailable' : entry.shaderKind ? 'shader' : 'keyframes';
    stats[`${timing} ${how}`] = (stats[`${timing} ${how}`] ?? 0) + 1;
    entries.push(entry);
  }
  const ids = new Set(entries.map((e) => e.id));
  if (ids.size !== entries.length) throw Error('Two clip motions share an id.');
  // Programs and every other motion stay; earlier clip listings are replaced.
  const kept = manifest.filter((e) => !(typeof e.id === 'string' && ids.has(e.id)));
  writeManifest('motions', [...kept, ...entries], { root });
  console.log({ packs: entries.length, ...stats });
}

if (import.meta.main) await main();
