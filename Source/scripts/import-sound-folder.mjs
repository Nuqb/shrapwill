// Imports a folder of loose sound-effect files (for example a downloaded SFX pack) into the
// external content pack as library sound effects. The folder is only read. Each file becomes
// one `audio.json` entry named from its file name and listed under categories read from its
// folder and file names (scripts/sound-folder.mjs). Identical files are listed once.
//
//   node scripts/import-sound-folder.mjs --folder <dir> --collection <id> [--root <pack>]
//        [--skip-levels <n>] [--default-category "<relative folder>=<Category>"]...
//        [--dry-run] [--list]
//
// `--collection` names the import (letters, digits, `-`); re-running with the same name
// replaces that collection's entries, so a run is repeatable. `--skip-levels` ignores the
// first folder levels when they name sub-packs rather than kinds of sound.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { journal, packRoot, readManifest, writeBlob, writeManifest } from './source-pack/index.mjs';
import { sniffAudioExtension } from './source-motion-media.mjs';
import {
  coverColor,
  distinctNames,
  soundCategories,
  soundExtensions,
  soundId,
  soundName,
} from './sound-folder.mjs';

const run = promisify(execFile);
const ffprobe =
  process.env.SHRAPWILL_FFPROBE || path.resolve(import.meta.dirname, '../../App/ffprobe.exe');
const ffmpeg =
  process.env.SHRAPWILL_FFMPEG || path.resolve(import.meta.dirname, '../../App/ffmpeg.exe');
const collectionPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const round = (value) => Math.round(value * 1000) / 1000;

function walk(directory) {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    .flatMap((entry) => {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) return walk(full);
      return entry.isFile() ? [full] : [];
    });
}
/** A 288x162 PNG of the sound's waveform, like the library's other sound-effect covers. */
async function waveformCover(file, color, options) {
  const output = path.join(options.scratch, `${createHash('sha1').update(file).digest('hex')}.png`);
  const filter =
    `color=c=0x1b1d24:s=288x162[bg];` +
    `[0:a]aformat=channel_layouts=mono,showwavespic=s=288x118:colors=0x${color}:scale=sqrt[wave];` +
    `[bg][wave]overlay=0:22,format=rgb24`;
  try {
    await run(ffmpeg, [
      '-v',
      'error',
      '-y',
      '-i',
      file,
      '-filter_complex',
      filter,
      '-frames:v',
      '1',
      output,
    ]);
    return await writeBlob(output, 'png', { root: options.root });
  } finally {
    fs.rmSync(output, { force: true });
  }
}
async function duration(file) {
  const { stdout } = await run(ffprobe, [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=nw=1:nk=1',
    file,
  ]);
  return Number(stdout.trim()) || 0;
}
async function sha256(file) {
  const digest = createHash('sha256');
  await pipeline(fs.createReadStream(file), digest);
  return digest.digest('hex');
}

/** Reads one file into a manifest entry, storing its bytes unless this is a dry run. */
async function importFile(file, relative, options) {
  const ext = sniffAudioExtension(file);
  if (!ext) throw Error('The file is not a readable MP3, WAV, Ogg or M4A file.');
  const seconds = await duration(file);
  if (!(seconds > 0)) throw Error('The audio duration could not be read.');
  const stored = options.dryRun
    ? { sha256: await sha256(file), ext }
    : await writeBlob(file, ext, { root: options.root });
  const categories = soundCategories(relative, options);
  const cover = options.dryRun
    ? undefined
    : await waveformCover(file, coverColor(categories[0]), options);
  return {
    id: soundId(options.collection, relative),
    role: 'sound-effect',
    name: soundName(relative),
    category: categories[0],
    categories,
    duration: round(seconds),
    file: stored,
    ...(cover ? { cover } : {}),
    source: { collection: options.collection, file: relative },
  };
}

/** One entry per distinct file: a copy elsewhere in the folder adds its categories. */
function mergeCopies(entries) {
  const bySha = new Map();
  for (const entry of entries) {
    const first = bySha.get(entry.file.sha256);
    if (!first) bySha.set(entry.file.sha256, entry);
    else first.categories = [...new Set([...first.categories, ...entry.categories])];
  }
  return [...bySha.values()];
}

async function collect(options, log) {
  const counts = { files: 0, skipped: 0, failed: 0 };
  const entries = [];
  for (const file of walk(options.folder)) {
    const relative = path.relative(options.folder, file).split(path.sep).join('/');
    if (!soundExtensions.includes(path.extname(file).toLowerCase())) {
      counts.skipped++;
      options.notes.push(`skipped ${relative}: not an audio file`);
      continue;
    }
    counts.files++;
    try {
      entries.push(await importFile(file, relative, options));
      log?.append({ pack: relative, status: 'verified' });
    } catch (error) {
      counts.failed++;
      options.notes.push(`failed ${relative}: ${error.message}`);
      log?.append({ pack: relative, status: 'failed', reason: error.message });
    }
  }
  return { counts, entries };
}

/** Replaces this collection's entries; files already listed by another source are left out. */
function publish(entries, options) {
  const current = readManifest('audio', { root: options.root }).entries;
  const kept = current.filter((e) => e.source?.collection !== options.collection);
  const listed = new Set(kept.map((e) => e.file?.sha256).filter(Boolean));
  const added = distinctNames(entries.filter((e) => !listed.has(e.file.sha256)));
  if (!options.dryRun) writeManifest('audio', [...kept, ...added], { root: options.root });
  return { added, alreadyListed: entries.length - added.length };
}

function parseDefaults(values = []) {
  return Object.fromEntries(
    values.map((value) => {
      const split = value.indexOf('=');
      if (split < 1) throw Error(`--default-category expects "<folder>=<Category>": ${value}`);
      return [value.slice(0, split).replaceAll('\\', '/'), value.slice(split + 1).trim()];
    }),
  );
}
function options() {
  const { values } = parseArgs({
    options: {
      folder: { type: 'string' },
      collection: { type: 'string' },
      root: { type: 'string' },
      'skip-levels': { type: 'string', default: '0' },
      'default-category': { type: 'string', multiple: true },
      'dry-run': { type: 'boolean', default: false },
      list: { type: 'boolean', default: false },
    },
  });
  if (!values.folder || !fs.statSync(values.folder, { throwIfNoEntry: false })?.isDirectory())
    throw Error('--folder must name an existing folder.');
  if (!collectionPattern.test(values.collection ?? ''))
    throw Error('--collection must be lower-case letters, digits and "-".');
  return {
    folder: path.resolve(values.folder),
    collection: values.collection,
    root: packRoot(values.root),
    skipLevels: Number(values['skip-levels']) || 0,
    defaults: parseDefaults(values['default-category']),
    dryRun: values['dry-run'],
    list: values.list,
    notes: [],
  };
}

async function main() {
  const settings = options();
  console.log(
    `${settings.dryRun ? 'Dry run' : 'Importing'} ${settings.folder} into ${settings.root}`,
  );
  const log = settings.dryRun ? undefined : journal(settings.collection, { root: settings.root });
  settings.scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'shrapwill-sound-covers-'));
  const { counts, entries } = await collect(settings, log).finally(() =>
    fs.rmSync(settings.scratch, { recursive: true, force: true }),
  );
  const unique = mergeCopies(entries);
  const { added, alreadyListed } = publish(unique, settings);
  const byCategory = {};
  for (const entry of added)
    for (const category of entry.categories) byCategory[category] = (byCategory[category] ?? 0) + 1;
  if (settings.list)
    for (const e of added) console.log(`${e.name} | ${e.categories.join(', ')} | ${e.source.file}`);
  for (const note of settings.notes) console.log(note);
  console.log(
    JSON.stringify({
      ...counts,
      copies: entries.length - unique.length,
      alreadyListed,
      added: added.length,
    }),
  );
  console.log(JSON.stringify(byCategory));
  if (counts.failed) process.exitCode = 1;
}

await main();
