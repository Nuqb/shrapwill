// Imports downloaded clip motions, text animations, music, sound effects, elements and
// backgrounds into the external content pack, and records voice-effect and portrait-effect
// mappings. Downloads are only read. Resumable: packs whose latest journal status is
// "verified" and whose manifest entry exists are skipped on the next run.
//
//   node scripts/import-source-transitions-motion-media.mjs [--root <pack>] [--downloads <folder>]
//        [--only motions,text,music,sfx,sounds,elements,backgrounds,voice,portrait]
//        [--sample <n>] [--dry-run] [--refresh] [--inventory <file.json>]
// `music` reads the audio folder, which holds both music and sound effects; `sounds` reads
// the sound-effect library. `--refresh` re-reads verified packs to update names and categories.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import {
  downloads as defaultDownloads,
  journal,
  packRoot,
  readManifest,
  writeBlob,
  writeManifest,
} from './source-pack/index.mjs';
import {
  audioFile,
  audioRole,
  clipMotion,
  humanSegment,
  libraryItem,
  mediaFile,
  textAnimation,
  voiceEffect,
  webmHasAlpha,
} from './source-motion-media.mjs';

const categories = {
  motions: { folder: 'resClipMotion', manifest: 'motions', convert: convertMotion(clipMotion) },
  text: { folder: 'resTextAnimation', manifest: 'motions', convert: convertMotion(textAnimation) },
  // The audio folder holds both music and sound effects; each item's sub-type decides.
  music: { folder: 'audio', manifest: 'audio', convert: convertAudio(undefined, '') },
  sfx: {
    folder: 'resSoundEffectTransition',
    manifest: 'audio',
    convert: convertAudio('sound-effect', 'audio.mp3'),
  },
  sounds: {
    folder: 'resAudioSound',
    manifest: 'audio',
    convert: convertAudio('sound-effect', 'downloadcommoncfg.cof'),
  },
  elements: { folder: 'element', manifest: 'media', convert: convertMedia('element') },
  backgrounds: { folder: 'media', manifest: 'media', convert: convertMedia('background') },
  voice: { folder: 'audioeffect', record: voiceEffect },
  portrait: { folder: 'backgroundremoval', record: humanSegment },
};
const ffprobe =
  process.env.SHRAPWILL_FFPROBE || path.resolve(import.meta.dirname, '../../App/ffprobe.exe');

function probe(file) {
  const output = execFileSync(
    ffprobe,
    ['-v', 'error', '-show_entries', 'format=duration:stream=width,height', '-of', 'json', file],
    { encoding: 'utf8' },
  );
  const value = JSON.parse(output);
  const video = value.streams?.find((s) => s.width);
  return {
    duration: Number(value.format?.duration) || 0,
    width: video?.width ?? 0,
    height: video?.height ?? 0,
  };
}
function convertMotion(classify) {
  return async (directory) => {
    const result = classify(directory);
    if (result.status === 'deferred') return { skip: result.reason, kind: result.kind };
    return {
      entry: result.entry,
      note: result.motionGraphics ? `motion graphics ${result.motionGraphics}` : undefined,
    };
  };
}
/** `role` fixes the library section; without it the download's audio sub-type decides. */
function convertAudio(role, preferred) {
  return async (directory, { store }) => {
    const audio = audioFile(directory, preferred);
    if (!audio) throw Error('The item has no single audio file.');
    const itemRole = role ?? audioRole(directory);
    if (!itemRole) throw Error('The item is neither music nor a sound effect.');
    const { duration } = probe(audio.file);
    if (!(duration > 0)) throw Error('The audio duration could not be read.');
    const cover = path.join(directory, 'thumbnail.png');
    return {
      entry: {
        ...libraryItem(directory, itemRole),
        duration: round(duration),
        file: await store(audio.file, audio.ext),
        ...(fs.existsSync(cover) ? { cover: await store(cover) } : {}),
      },
    };
  };
}
function convertMedia(role) {
  return async (directory, { store }) => {
    const file = mediaFile(directory);
    if (!file) throw Error('The item has no single media file.');
    const { duration, width, height } = probe(file);
    if (!width || !height) throw Error('The media has no picture.');
    const cover = path.join(directory, 'thumbnail.png');
    return {
      entry: {
        ...libraryItem(directory, role),
        duration: round(duration),
        width,
        height,
        hasAlpha: webmHasAlpha(file),
        file: await store(file),
        ...(fs.existsSync(cover) ? { cover: await store(cover) } : {}),
      },
    };
  };
}
const round = (value) => Math.round(value * 1000) / 1000;

function packs(downloads, folder, sample) {
  const directory = path.join(downloads, folder);
  if (!fs.existsSync(directory)) return [];
  const names = fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  return (sample ? names.slice(0, sample) : names).map((name) => path.join(directory, name));
}

/** Replaces entries by id, and by source pack when a re-import changes an item's id. */
function upsert(manifest, entries, { root, dryRun }) {
  if (dryRun || !entries.length) return;
  const incoming = new Map(entries.map((e) => [e.id, e]));
  const packs = new Set(entries.map((e) => e.source?.pack).filter(Boolean));
  const current = readManifest(manifest, { root }).entries.filter(
    (e) => !incoming.has(e.id) && !packs.has(e.source?.pack),
  );
  writeManifest(manifest, [...current, ...incoming.values()], { root });
}

async function importCategory(name, options) {
  const { folder, manifest, convert } = categories[name];
  const log = journal(folder, { root: options.root });
  const existing = new Set(
    readManifest(manifest, { root: options.root }).entries.map((e) => e.source?.pack ?? e.id),
  );
  const counts = { imported: 0, skipped: 0, unavailable: 0, deferred: 0, failed: 0 };
  const pending = [];
  const store = options.dryRun
    ? async () => ({ sha256: '0'.repeat(64), ext: 'bin' })
    : (file, ext = path.extname(file)) => writeBlob(file, ext, { root: options.root });
  const flush = () => {
    upsert(
      manifest,
      pending.map((p) => p.entry),
      options,
    );
    if (!options.dryRun)
      for (const p of pending) log.append({ pack: p.pack, status: 'verified', reason: p.note });
    pending.length = 0;
  };
  for (const directory of packs(options.downloads, folder, options.sample)) {
    const pack = path.basename(directory);
    if (!options.refresh && log.has(pack, 'verified') && existing.has(pack)) {
      counts.skipped++;
      continue;
    }
    try {
      const result = await convert(directory, { store });
      if (result.skip) {
        counts.deferred++;
        continue;
      }
      result.entry.source ??= { pack };
      counts[result.entry.unavailable ? 'unavailable' : 'imported']++;
      pending.push({ pack, entry: result.entry, note: result.entry.unavailable ?? result.note });
      if (pending.length >= 25) flush();
    } catch (error) {
      counts.failed++;
      if (!options.dryRun) log.append({ pack, status: 'failed', reason: error.message });
      options.failures.push({ category: name, pack, reason: error.message });
    }
  }
  flush();
  return counts;
}

function recordCategory(name, options) {
  const { folder, record } = categories[name];
  const results = packs(options.downloads, folder, options.sample).flatMap((d) => record(d) ?? []);
  if (!options.dryRun) {
    const log = journal(folder, { root: options.root });
    for (const r of results)
      log.append({
        pack: r.pack,
        status: r.status === 'mapped' ? 'verified' : 'failed',
        reason: r.note ?? r.reason,
      });
  }
  return results;
}

function inventory(options) {
  const motionPacks = packs(options.downloads, categories.motions.folder);
  const deferred = motionPacks.filter((d) => {
    try {
      return clipMotion(d).status === 'deferred';
    } catch {
      return false;
    }
  });
  const textPacks = packs(options.downloads, categories.text.folder).flatMap((d) => {
    try {
      const r = textAnimation(d);
      return [
        {
          pack: path.basename(d),
          status: r.status,
          motionGraphics: r.motionGraphics,
          effectId: r.effectId,
          reason: r.entry.unavailable,
        },
      ];
    } catch (error) {
      return [{ pack: path.basename(d), status: 'failed', reason: error.message }];
    }
  });
  return {
    clipMotionShaderPacks: deferred.map((d) => path.basename(d)),
    textAnimations: textPacks,
    voiceEffects: recordCategory('voice', { ...options, dryRun: true }),
    portraitSegmentation: recordCategory('portrait', { ...options, dryRun: true }),
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      root: { type: 'string' },
      downloads: { type: 'string' },
      only: { type: 'string' },
      sample: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      refresh: { type: 'boolean', default: false },
      inventory: { type: 'string' },
    },
  });
  const options = {
    root: packRoot(values.root),
    downloads: path.resolve(values.downloads || defaultDownloads),
    sample: values.sample ? Number(values.sample) : 0,
    dryRun: values['dry-run'],
    refresh: values.refresh,
    failures: [],
  };
  const selected = values.only ? values.only.split(',') : Object.keys(categories);
  const unknown = selected.filter((name) => !categories[name]);
  if (unknown.length) throw Error(`Unknown categories: ${unknown.join(', ')}`);
  console.log(
    `${options.dryRun ? 'Dry run' : 'Importing'} from ${options.downloads} into ${options.root}`,
  );
  const summary = {};
  for (const name of selected) {
    summary[name] = categories[name].record
      ? recordCategory(name, options).reduce(
          (c, r) => ({ ...c, [r.status ?? 'listed']: (c[r.status ?? 'listed'] ?? 0) + 1 }),
          {},
        )
      : await importCategory(name, options);
    console.log(name.padEnd(12), JSON.stringify(summary[name]));
  }
  for (const failure of options.failures)
    console.log(`failed ${failure.category}/${failure.pack}: ${failure.reason}`);
  if (values.inventory) {
    fs.writeFileSync(values.inventory, JSON.stringify(inventory(options), null, 2) + '\n');
    console.log(`Inventory written to ${values.inventory}`);
  }
  return summary;
}

await main();
