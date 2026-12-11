// Imports one downloaded title design folder: parse, convert, and (unless dry) store its
// media, fonts and cover in the content pack. Downloaded folders are only read.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { writeBlob } from '../source-pack/index.mjs';
import { mapCategory } from './categories.mjs';
import { downloadedFonts, fontIndex, systemFonts } from './fonts.mjs';
import { parseJsonTitle } from './json-title.mjs';
import { resolveMedia, resolveTextures } from './pack-media.mjs';
import { convertDesign } from './template.mjs';
import { textAnimationDesign } from './text-animations.mjs';
import { templateError } from './validate.mjs';
import { parseXmlTitle } from './xml-title.mjs';

const MAX_FONTS = 32;
const readText = (file) => fs.readFileSync(file, 'utf8').replace(/^ï»¿/, '');

/** The design file of the root Data/ folder; aspect folders (All, 16_9, 9_16) are duplicates. */
export function designFile(directory) {
  for (const name of ['data.json', 'data.xml']) {
    const file = path.join(directory, 'Data', name);
    if (fs.existsSync(file)) return file;
  }
  return undefined;
}

/** Public display metadata only; resource records also hold unrelated private fields. */
export function packInfo(directory) {
  const file = path.join(directory, 'resinfo.json');
  let data = {};
  try {
    data = fs.existsSync(file) ? JSON.parse(readText(file)) : {};
  } catch {
    data = {};
  }
  const name = data.titles?.en || data.slug || path.basename(directory);
  const categories = (data.categories ?? []).map(({ id, name: label }) => ({ id, name: label }));
  return { name: String(name).replace(/_/g, ' ').trim(), categories };
}

/** Kinds of downloaded folders: layered title designs and text animation presets. */
export const packKinds = {
  title: { folder: 'title', category: undefined },
  animation: { folder: 'resTextAnimation', category: { id: '265038', path: ['Title Effects'] } },
};

/**
 * XML designs do not store their canvas; the cover image's aspect tells portrait and square
 * designs from the usual 1920x1080 one.
 */
export function coverCanvas(directory) {
  const file = path.join(directory, 'thumbnail.png');
  const header = fs.existsSync(file) ? fs.readFileSync(file).subarray(0, 24) : Buffer.alloc(0);
  if (header.length < 24 || header.toString('latin1', 12, 16) !== 'IHDR') return undefined;
  const ratio = header.readUInt32BE(16) / header.readUInt32BE(20);
  if (ratio < 0.8) return { width: 1080, height: 1920 };
  if (ratio < 1.25) return { width: 1080, height: 1080 };
  return { width: 1920, height: 1080 };
}

/** Neutral design for a folder's design file: {design} or {reason}. Throws on bad data. */
export function parseDesign(file, kind = 'title') {
  const text = readText(file);
  const directory = path.dirname(path.dirname(file));
  if (kind === 'animation') return textAnimationDesign(text, path.basename(directory));
  if (file.endsWith('.json')) return { design: parseJsonTitle(text) };
  return { design: parseXmlTitle(text, coverCanvas(directory)) };
}

/** Stable entry id from the folder name and the design bytes. */
export function entryId(directory, file) {
  const digest = createHash('sha256')
    .update(path.basename(directory))
    .update('\0')
    .update(file ? fs.readFileSync(file) : '')
    .digest('hex');
  const slug = path
    .basename(directory)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `title-${slug}-${digest.slice(0, 10)}`;
}

async function storeFonts(fonts, { dryRun, root }) {
  const stored = [];
  for (const font of fonts.slice(0, MAX_FONTS)) {
    const ext = path.extname(font.file).slice(1).toLowerCase();
    const ref = dryRun
      ? { sha256: '0'.repeat(64), ext }
      : await writeBlob(font.file, ext, { root });
    stored.push({ family: font.family, style: font.style, weight: font.weight, ...ref });
  }
  return stored;
}

/** Image type from the first bytes; some covers named .png are WebP, JPEG or GIF. */
export function imageExtension(bytes) {
  if (bytes.subarray(0, 4).toString('latin1') === '\x89PNG') return 'png';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP')
    return 'webp';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
  if (bytes.toString('latin1', 0, 3) === 'GIF') return 'gif';
  return undefined;
}

async function storeCover(directory, { dryRun, root }) {
  const file = path.join(directory, 'thumbnail.png');
  if (!fs.existsSync(file)) return undefined;
  const ext = imageExtension(fs.readFileSync(file).subarray(0, 12));
  if (!ext) return undefined;
  return dryRun ? { sha256: '0'.repeat(64), ext } : writeBlob(file, ext, { root });
}

const unsupported = (reason) => ({
  status: 'unsupported',
  reasons: [reason],
  ignoredEffects: [],
  unsupportedAnimations: [],
});

/** Converts the design; returns {template?, support}. */
async function convertPack(directory, file, options) {
  let parsed;
  try {
    parsed = parseDesign(file, options.kind);
  } catch (error) {
    return { support: unsupported(`unreadable design: ${error.message}`) };
  }
  if (parsed.reason) return { support: unsupported(parsed.reason) };
  const { design } = parsed;
  const packFonts = fontIndex([path.join(directory, 'Font'), path.join(directory, 'Data')]);
  const media = await resolveMedia(design, directory, options);
  const textures = await resolveTextures(design, directory, options);
  const fonts = options.systemFonts ?? systemFonts();
  const sharedFonts = options.sharedFonts ?? downloadedFonts(path.dirname(path.dirname(directory)));
  const { template, support, bundledFonts, effectNames } = convertDesign(design, {
    packFonts,
    systemFonts: fonts,
    sharedFonts,
    media,
    textures,
  });
  if (support.status === 'unsupported') return { support, effectNames };
  template.fonts = await storeFonts(bundledFonts, options);
  const error = templateError(template);
  return error
    ? { support: unsupported(`invalid template: ${error}`) }
    : { template, support, effectNames };
}

/**
 * Imports one design folder. Options: {kind, root, dryRun, tools, systemFonts?}.
 * Every folder yields an entry; unsupported ones carry no template, only the reason.
 * Returns {pack, entry, support, fonts} where `fonts` are font manifest rows.
 */
export async function importPack(directory, options) {
  const file = designFile(directory);
  const { template, support, effectNames } = file
    ? await convertPack(directory, file, options)
    : { support: unsupported('no design data') };
  const info = packInfo(directory);
  const kind = packKinds[options.kind ?? 'title'];
  const entry = {
    id: entryId(directory, file),
    name: info.name,
    category: kind.category ?? mapCategory(info.categories),
    cover: await storeCover(directory, options),
    source: `${kind.folder}/${path.basename(directory)}`,
    ...(template ? { template } : {}),
    support,
  };
  return {
    pack: path.basename(directory),
    entry,
    support,
    effectNames,
    fonts: template?.fonts ?? [],
  };
}
