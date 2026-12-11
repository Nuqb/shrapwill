// Content pack storage: write-once content-addressed blobs and atomic manifests.
// The pack lives outside the repository; nothing here touches source assets.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';

export const defaultPackRoot = 'H:/Video Editing/Shrapwill Content';
export const manifestKinds = Object.freeze([
  'titles',
  'effects',
  'transitions',
  'overlays',
  'motions',
  'audio',
  'media',
]);
const hashPattern = /^[0-9a-f]{64}$/;
const extensionPattern = /^[a-z0-9]{1,8}$/;

/** Pack root: explicit option, SHRAPWILL_CONTENT_PACK, then the default. */
export function packRoot(root) {
  return path.resolve(root || process.env.SHRAPWILL_CONTENT_PACK || defaultPackRoot);
}
export function normalizeExtension(ext) {
  const value = String(ext ?? '')
    .replace(/^\./, '')
    .toLowerCase();
  if (!extensionPattern.test(value)) throw Error(`Invalid content extension: ${ext}`);
  return value;
}
export function isBlobReference(value) {
  return (
    typeof value?.sha256 === 'string' &&
    hashPattern.test(value.sha256) &&
    typeof value.ext === 'string' &&
    extensionPattern.test(value.ext)
  );
}
export function blobPath({ sha256, ext }, { root } = {}) {
  if (!isBlobReference({ sha256, ext })) throw Error(`Invalid content blob: ${sha256}.${ext}`);
  return path.join(packRoot(root), 'content', sha256.slice(0, 2), `${sha256}.${ext}`);
}

function temporaryBeside(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
}
/** Renames into place; an existing blob with the same hash already holds these bytes. */
function publish(temporary, destination, { replace }) {
  try {
    if (!replace && fs.existsSync(destination)) return;
    fs.renameSync(temporary, destination);
  } catch (error) {
    // A concurrent writer may have published the same content-addressed blob.
    if (replace || !fs.existsSync(destination)) throw error;
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
async function hashFile(file) {
  const digest = createHash('sha256');
  await pipeline(fs.createReadStream(file), digest);
  return digest.digest('hex');
}
async function stageInput(input, temporary) {
  if (typeof input === 'string') {
    // Copy first and hash the copy so a file changing mid-import cannot mismatch.
    await fs.promises.copyFile(input, temporary, fs.constants.COPYFILE_EXCL);
    return hashFile(temporary);
  }
  if (!(input instanceof Uint8Array)) throw Error('writeBlob expects a file path or bytes');
  fs.writeFileSync(temporary, input, { flag: 'wx' });
  return createHash('sha256').update(input).digest('hex');
}

/**
 * Stores a file path or bytes once by SHA-256 and returns its {sha256, ext}.
 * Existing blobs are never rewritten; the original input is only read.
 */
export async function writeBlob(input, ext, { root } = {}) {
  const extension = normalizeExtension(ext);
  const staging = temporaryBeside(path.join(packRoot(root), 'content', 'staging'));
  try {
    const sha256 = await stageInput(input, staging);
    const reference = { sha256, ext: extension };
    const destination = blobPath(reference, { root });
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    publish(staging, destination, { replace: false });
    return reference;
  } finally {
    fs.rmSync(staging, { force: true });
  }
}

function stageInputSync(input, temporary) {
  if (typeof input === 'string') {
    fs.copyFileSync(input, temporary, fs.constants.COPYFILE_EXCL);
    return createHash('sha256').update(fs.readFileSync(temporary)).digest('hex');
  }
  if (!(input instanceof Uint8Array)) throw Error('writeBlobSync expects a file path or bytes');
  fs.writeFileSync(temporary, input, { flag: 'wx' });
  return createHash('sha256').update(input).digest('hex');
}
/** Synchronous writeBlob for importers whose recipe builders are synchronous. */
export function writeBlobSync(input, ext, { root } = {}) {
  const extension = normalizeExtension(ext);
  const staging = temporaryBeside(path.join(packRoot(root), 'content', 'staging'));
  try {
    const reference = { sha256: stageInputSync(input, staging), ext: extension };
    const destination = blobPath(reference, { root });
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    publish(staging, destination, { replace: false });
    return reference;
  } finally {
    fs.rmSync(staging, { force: true });
  }
}

/** Serializes with sorted object keys so identical content has identical bytes. */
export function canonicalJson(value) {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}
function entryKey(entry) {
  const key = entry?.id ?? entry?.kind ?? entry?.key;
  return typeof key === 'string' ? key : '';
}
function compareEntries(left, right) {
  const byKey = entryKey(left).localeCompare(entryKey(right), 'en');
  return byKey || canonicalJson(left).localeCompare(canonicalJson(right), 'en');
}
function* blobReferences(value) {
  if (!value || typeof value !== 'object') return;
  if (!Array.isArray(value) && 'sha256' in value) yield value;
  for (const item of Object.values(value)) yield* blobReferences(item);
}
function validateReferences(entries, root) {
  for (const reference of blobReferences(entries)) {
    if (!isBlobReference(reference))
      throw Error(`Manifest media must be {sha256, ext}: ${canonicalJson(reference)}`);
    if (!fs.existsSync(blobPath(reference, { root })))
      throw Error(`Manifest references a missing blob: ${reference.sha256}.${reference.ext}`);
  }
}
function writeJsonAtomically(file, value) {
  const text = JSON.stringify(JSON.parse(canonicalJson(value)), null, 2) + '\n';
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
  const temporary = temporaryBeside(file);
  fs.writeFileSync(temporary, text, { flag: 'wx' });
  publish(temporary, file, { replace: true });
  return true;
}

function manifestFile(kind, root) {
  if (!manifestKinds.includes(kind)) throw Error(`Unknown manifest kind: ${kind}`);
  return path.join(packRoot(root), 'manifests', `${kind}.json`);
}
/** Writes <root>/manifests/<kind>.json as {version: 1, entries} in a stable order. */
export function writeManifest(kind, entries, { root } = {}) {
  const file = manifestFile(kind, root);
  if (!Array.isArray(entries)) throw Error('Manifest entries must be an array');
  validateReferences(entries, root);
  writeJsonAtomically(file, { version: 1, entries: [...entries].sort(compareEntries) });
  return file;
}
export function readManifest(kind, { root } = {}) {
  const file = manifestFile(kind, root);
  if (!fs.existsSync(file)) return { version: 1, entries: [] };
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (manifest.version !== 1 || !Array.isArray(manifest.entries))
    throw Error(`Unsupported content manifest: ${file}`);
  return manifest;
}
const imported = /^[a-z]+_(.+_[0-9a-f]{8}|lut_[0-9a-f]{16})$/;
/**
 * Gives entries the identifier the library already stores for the same resource.
 * Imported identifiers end in a content hash; only the leading word changed over time,
 * and saved projects refer to the stored form.
 */
export function keepIdentifiers(entries, stored) {
  const known = new Map();
  for (const { kind } of stored) {
    const name = typeof kind === 'string' && kind.match(imported)?.[1];
    if (name) known.set(name, kind);
  }
  return entries.map((entry) => {
    const kind = known.get(entry.kind.match(imported)?.[1]);
    return kind && kind !== entry.kind ? { ...entry, kind } : entry;
  });
}
/**
 * Adds or replaces entries by their stable `kind`; other entries are kept. Only the
 * incoming entries are validated, so large manifests can be extended in batches.
 */
export function upsertManifest(kind, entries, { root } = {}) {
  const file = manifestFile(kind, root);
  if (!Array.isArray(entries) || entries.some((entry) => typeof entry?.kind !== 'string'))
    throw Error('Upserted manifest entries need a string kind');
  validateReferences(entries, root);
  const stored = readManifest(kind, { root }).entries;
  const incoming = new Map(keepIdentifiers(entries, stored).map((entry) => [entry.kind, entry]));
  const retained = stored.filter((entry) => !incoming.has(entry.kind));
  const merged = [...retained, ...incoming.values()].sort(compareEntries);
  writeJsonAtomically(file, { version: 1, entries: merged });
  return file;
}

/** Writes <root>/manifests/fonts.json as [{family, style, weight, sha256, ext}]. */
export function writeFontManifest(fonts, { root } = {}) {
  for (const font of fonts) {
    const valid =
      typeof font.family === 'string' &&
      typeof font.style === 'string' &&
      Number.isInteger(font.weight);
    if (!valid) throw Error(`Invalid font entry: ${canonicalJson(font)}`);
  }
  validateReferences(fonts, root);
  const sorted = fonts
    .map(({ family, style, weight, sha256, ext }) => ({ family, style, weight, sha256, ext }))
    .sort(
      (a, b) =>
        a.family.localeCompare(b.family, 'en') ||
        a.weight - b.weight ||
        a.style.localeCompare(b.style, 'en') ||
        a.sha256.localeCompare(b.sha256),
    );
  const file = path.join(packRoot(root), 'manifests', 'fonts.json');
  writeJsonAtomically(file, sorted);
  return file;
}
