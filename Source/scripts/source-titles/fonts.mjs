// Resolves the font names stored in title designs to font files and measures text with them.
// Fonts shipped inside a pack are copied into the content pack; installed system fonts are only
// referenced by family because every Windows machine has them.
import fs from 'node:fs';
import path from 'node:path';
import { parseFont } from './font-file.mjs';

const fontPattern = /\.(ttf|otf|ttc)$/i;
/** Lowercase letters and digits of any script, so CJK font names keep a key. */
export const normalizedFontName = (name) =>
  String(name ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Style words some designs store in a localized form (Catalan and Spanish Windows names). */
const LOCALIZED_STYLES = [
  [/\bnegreta\b/gi, 'Bold'],
  [/\bnegrita\b/gi, 'Bold'],
  [/\bcursiva\b/gi, 'Italic'],
  [/\bnormal\b/gi, 'Regular'],
];
const STYLE_SUFFIX =
  /\s+(regular|normal|bold|italic|medium|light|black|semibold|negreta|negrita|cursiva)$/i;

/**
 * Names to try for a stored font name: as stored, with English style words, then with
 * trailing style words removed one at a time ("Arial Black Normal" tries "Arial Black"
 * before "Arial").
 */
export function fontNameCandidates(name) {
  const stored = String(name ?? '').trim();
  const english = LOCALIZED_STYLES.reduce(
    (text, [word, style]) => text.replace(word, style),
    stored,
  );
  const names = [stored, english];
  for (let shorter = stored.replace(STYLE_SUFFIX, ''); shorter !== names.at(-1); ) {
    names.push(shorter);
    shorter = shorter.replace(STYLE_SUFFIX, '');
  }
  return [...new Set(names.map(normalizedFontName).filter(Boolean))];
}

function fontKeys(font, file) {
  const base = path.basename(file).replace(fontPattern, '').replace(/^\d+_/, '');
  return [
    font.fullName,
    font.postscriptName,
    `${font.family} ${font.style}`,
    `${font.legacyFamily} ${font.legacyStyle}`,
    font.style.toLowerCase() === 'regular' ? font.family : '',
    font.legacyStyle.toLowerCase() === 'regular' ? font.legacyFamily : '',
    base,
  ]
    .map(normalizedFontName)
    .filter(Boolean);
}

function readFont(file) {
  try {
    return { ...parseFont(fs.readFileSync(file)), file };
  } catch {
    return undefined; // Damaged or unsupported font files are treated as missing.
  }
}

function fontFiles(directory) {
  if (!directory || !fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory)
    .filter((name) => fontPattern.test(name))
    .sort()
    .map((name) => path.join(directory, name));
}

/** Index of normalized names to parsed fonts; earlier directories win. */
export function fontIndex(directories) {
  const index = new Map();
  const fonts = directories.flatMap(fontFiles).map(readFont).filter(Boolean);
  for (const font of fonts)
    for (const key of fontKeys(font, font.file)) if (!index.has(key)) index.set(key, font);
  return index;
}

let systemIndex;
/** Installed Windows fonts (machine and current user), read once per process. */
export function systemFonts() {
  systemIndex ??= fontIndex([
    path.join(process.env.WINDIR || 'C:/Windows', 'Fonts'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft/Windows/Fonts'),
  ]);
  return systemIndex;
}

/**
 * Finds a design's font by name: the pack's own fonts first, then installed fonts.
 * Returns {font, bundled} or undefined when neither has it.
 */
export function resolveFont(name, packFonts, system = systemFonts(), shared = new Map()) {
  for (const key of fontNameCandidates(name)) {
    const own = packFonts.get(key);
    if (own) return { font: own, bundled: true };
    const installed = system.get(key);
    if (installed) return { font: installed, bundled: false };
  }
  // Many designs name a font that only another downloaded design or font pack ships.
  for (const key of fontNameCandidates(name)) {
    const elsewhere = shared.get(key);
    if (elsewhere) return { font: elsewhere, bundled: true };
  }
  return undefined;
}

const sharedIndexes = new Map();
/**
 * Fonts shipped anywhere in the downloads folder (every title, text animation and font
 * pack), read once per process. Used only when a design's own and installed fonts lack it.
 */
export function downloadedFonts(downloads) {
  if (!sharedIndexes.has(downloads)) {
    const folders = (folder) => {
      const base = path.join(downloads, folder);
      return fs.existsSync(base) ? fs.readdirSync(base).map((name) => path.join(base, name)) : [];
    };
    const packs = [...folders('title'), ...folders('resTextAnimation')];
    const fontPacks = folders('resFont');
    const directories = [
      ...packs.map((pack) => path.join(pack, 'Font')),
      ...fontPacks.flatMap((pack) => [pack, path.join(pack, 'Font')]),
    ];
    sharedIndexes.set(downloads, fontIndex(directories));
  }
  return sharedIndexes.get(downloads);
}

/** Width in em of one line, with extra spacing in em after every character but the last. */
export function lineWidthEm(font, text, spacingEm = 0) {
  const characters = [...text];
  const fallback = 0.55;
  const advance = characters.reduce((sum, c) => sum + (font?.advance(c) ?? fallback), 0);
  return advance + spacingEm * Math.max(0, characters.length - 1);
}
