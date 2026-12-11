// Names and library categories for a folder of loose sound-effect files, used by
// import-sound-folder.mjs. Pure functions; nothing here reads or writes the content pack.
import path from 'node:path';

/** Audio containers the library can list; anything else in the folder is reported and skipped. */
export const soundExtensions = Object.freeze(['.mp3', '.wav', '.ogg', '.m4a']);

/**
 * Category keywords, matched against each folder name and the file name (lower case).
 * Order matters: within one name, categories are listed in this order.
 */
export const categoryRules = Object.freeze([
  ['Guns', /gun|pistol|rifle|shotgun|\bsmg\b|sniper|rocket launcher|glock|bullet|\bak47\b/],
  ['Sub Drop', /sub ?drop/],
  ['Riser', /riser|build ?up/],
  ['Whoosh', /whoosh|woosh|swoosh|swish|\bwhip\b|fly ?by|whizz?y?by/],
  ['Impact', /\bhits?\b|impact|braam|\bboom\b|punch|bass drop|thunder|bonk/],
  ['Glitch', /glitch|distort/],
  ['Transition', /transition|\breverse\b/],
  ['Slow Motion', /slow ?mo/],
  ['Horror & Suspense', /horror|tension|scary|creepy|scream|paranormal|suspense|monster/],
  ['Cinematic', /cinematic|trailer|dramatic|\bepic\b|\bhorns?\b/],
  ['Camera & Film', /camera|shutter|\blens\b|autofocus|\b8mm\b|\bfilm\b/],
  ['Notification', /notification|notifikasi|\bping\b|discord/],
  ['UI SFX', /\bui\b|\bhud\b|interface|confirm|\bselect\b|\bbips?\b|\bbeeps?\b/],
  ['Click', /click|button|\bsnap/],
  ['Beep & Bell', /\bbells?\b|\bding\b/],
  ['Pop', /\bpop\b/],
  ['Typing', /typing|keyboard|tuping/],
  ['Money', /cash register|cha ?ching|kaching|\bcoin\b|jackpot|apple pay/],
  ['Magic', /magic|sparkle|glitter|gleam|healing|angels/],
  ['Applause', /applause|\bclap|cheer/],
  ['Laughter', /laugh/],
  ['Clock', /clock|ticking/],
  ['Fire', /\bfire\b|flame|katon/],
  ['Water', /water|droplet|\bdrip\b|bubble|splash/],
  ['Trains', /subway|\btrains?\b/],
  ['Ambience', /ambien|ambiance|drone|rumble|\bwind(y)?\b|atmos/],
  ['Game', /minecraft|mario|valorant|\btf2\b|among.?us|gaming|hitmarker|sonic/],
  ['Anime', /anime|one ?piece|naruto|dragon ?ball|sukuna|ara ara/],
  ['ASMR', /\basmr\b/],
  ['Foley', /\bgears?\b|\bchains?\b|chainsrattling|wrench|\bdrag\b|scrape|\bslide\b|chalk/],
  ['Memes', /\bmemes?\b|famous sound|^fa+h+\b|\bmlg\b|bruh|sheesh|rizz|sigma|emotional.damage/],
]);

/** Pixabay-style uploader names prepended to downloaded file names. */
const uploaderPrefixes = [
  'alesiadavina',
  'audiopapkin',
  'bryansantosbreton',
  'dragon-studio',
  'floraphonic',
  'freesound_community',
  'gd_salman',
  'giridharani',
  'jusatti890',
  'liecio',
  'miraclei',
  'preshkeyzmusic',
  'soundreality',
  'sounds_ykt',
  'thefealdoproject',
  'trading_nation',
  'universfield',
  'u_[a-z0-9]{10}',
  'yodguard',
  '\\d{6,}',
];
const uploader = new RegExp(`^(${uploaderPrefixes.join('|')})-`, 'i');
/** Download-site and library tags that say nothing about the sound. */
const noise = [
  /^y2mate\.com\s*-\s*/i,
  /^ES_/,
  /\((getmp3\.pro|HD|\d+ ?kbps)\)/gi,
  /-SoundBible\.com/gi,
  /\s*-\s*(gaming\s+)?sound effect(\s+hd)?\b/gi,
  /_?-?sound-effect(?=[-_ ]|$)/gi,
  /_(BLASTWAVEFX|SFXBible_ss)_?\d*/gi,
  /\s*-\s*(CRussomFX|Epidemic Sound)/gi,
  /_HutchSFX/gi,
  /-?mp3cut/gi,
];
const acronyms = new Set([
  'UI',
  'HUD',
  'SFX',
  'MLG',
  'GTA',
  'TF2',
  'DSLR',
  'AK47',
  'SMG',
  'FX',
  'EFX',
]);

/** Capitalizes each word; an all-capitals name of several words becomes title case. */
function titleCase(name) {
  const words = name.split(' ');
  const capitals = name === name.toUpperCase() && /[A-Z]{2}/.test(name);
  const shouting = capitals && (words.length > 1 || /^[A-Z]{5,}$/.test(name));
  return words
    .map((word) => {
      const upper = word.toUpperCase();
      if (acronyms.has(upper)) return upper;
      const rest = shouting ? word.slice(1).toLowerCase() : word.slice(1);
      return word[0].toUpperCase() + rest;
    })
    .join(' ');
}

/**
 * A readable library name from a file's relative path. A file named only by a number
 * ("01.wav") takes its folder's name first ("Swoosh Sounds Pack 2 01").
 */
export function soundName(relative) {
  const name = cleanName(path.basename(relative, path.extname(relative)));
  if (/[A-Za-z]/.test(name)) return titleCase(name);
  const folder = cleanName(path.basename(path.dirname(relative))).replace(/^\d+\s+/, '');
  const named = [folder, name].filter(Boolean).join(' ');
  return named ? titleCase(named) : path.basename(relative);
}
function cleanName(raw) {
  let name = raw;
  for (const pattern of noise) name = name.replace(pattern, ' ');
  return name
    .trim()
    .replace(uploader, '')
    .replace(/[-_ ]\d{4,}$/, '') // site download id
    .replace(/_[A-Za-z0-9]{7}$/, (tag) => (/[A-Z]/.test(tag) && /[a-z\d]/.test(tag) ? '' : tag))
    .replace(/^0{5,}\s*/, '')
    .replace(/\((\d+)\)/g, ' $1')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(.)\s+sound effects?(\s+hd)?$/i, '$1');
}

function matches(text) {
  const value = text.toLowerCase().replace(/[-_]+/g, ' ');
  return categoryRules.filter(([, pattern]) => pattern.test(value)).map(([category]) => category);
}

/**
 * Library categories for a file at `relative` (folder separators `/`). Folder names are
 * read deepest first, then the file name. The first `skipLevels` folders name collections
 * rather than kinds of sound and are ignored. `defaults` maps a relative folder to the
 * category used when no keyword matches; otherwise the sound is listed under `fallback`.
 */
export function soundCategories(
  relative,
  { skipLevels = 0, defaults = {}, fallback = 'Other' } = {},
) {
  const parts = relative.split('/');
  const file = path.basename(parts.pop(), path.extname(relative));
  const folders = parts.slice(skipLevels).reverse();
  const found = [...new Set([...folders.flatMap(matches), ...matches(file)])];
  if (found.length) return found;
  const folder = parts.join('/');
  const owner = Object.keys(defaults)
    .filter((key) => folder === key || folder.startsWith(`${key}/`))
    .sort((a, b) => b.length - a.length)[0];
  return [owner ? defaults[owner] : fallback];
}

/** A stable manifest id for a file inside a collection. */
export function soundId(collection, relative) {
  const stem = relative.slice(0, relative.length - path.extname(relative).length);
  const slug = stem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 120);
  return `audio:sfx:${collection}:${slug}`;
}

const coverPalette = [
  'f6ad55',
  '4fd1c5',
  '63b3ed',
  'b794f4',
  'f687b3',
  '68d391',
  'fc8181',
  'f6e05e',
];
/** Waveform colour for a category's covers, stable across runs. */
export function coverColor(category) {
  let hash = 0;
  for (const char of category) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return coverPalette[hash % coverPalette.length];
}

/** Gives repeated names a number so tiles stay distinguishable ("Whoosh", "Whoosh (2)"). */
export function distinctNames(entries) {
  const seen = new Map();
  return entries.map((entry) => {
    const key = entry.name.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    return count === 1 ? entry : { ...entry, name: `${entry.name} (${count})` };
  });
}
