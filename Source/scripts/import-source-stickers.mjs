// Copies downloaded stickers into Shrapwill's local sticker library.
// Originals are copied byte for byte; only public display metadata is cataloged.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { downloads, read } from './source-resources.mjs';
import { categoryTree, processNames, profile } from './source-paths.mjs';
import { stickerCategories, stickerRecord } from './sticker-library.mjs';

const source = path.join(downloads, 'element');
const library = path.resolve(
  process.env.SHRAPWILL_STICKERS || path.join(import.meta.dirname, '../../App/Stickers'),
);
const categoryFile = categoryTree;
const catalogFile = path.join(library, 'stickers.json');
const sourceLabels = [...new Set([...processNames, path.basename(path.dirname(profile))])]
  .filter((name) => name.length > 1)
  .sort((a, b) => b.length - a.length)
  .map((name) => name.split(' ').map(RegExp.escape).join('[ _-]+'));
const sourceLabel = sourceLabels.length ? new RegExp(sourceLabels.join('|'), 'gi') : null;
const rename = (name) => (sourceLabel ? name.replace(sourceLabel, 'Shrapwill') : name);
const previous = fs.existsSync(catalogFile)
  ? new Map(JSON.parse(read(catalogFile)).stickers.map((entry) => [entry.id, entry]))
  : new Map();

async function copyWithHash(from, to) {
  const digest = createHash('sha256');
  const temporary = `${to}.partial`;
  await pipeline(
    fs.createReadStream(from),
    async function* (chunks) {
      for await (const chunk of chunks) {
        digest.update(chunk);
        yield chunk;
      }
    },
    fs.createWriteStream(temporary),
  );
  fs.renameSync(temporary, to);
  return digest.digest('hex');
}

function unchanged(entry, to, bytes) {
  return entry?.sha256 && fs.existsSync(to) && fs.statSync(to).size === bytes;
}

async function importSticker(directory) {
  const resource = JSON.parse(read(path.join(source, directory, 'resinfo.json')));
  const dataDirectory = path.join(source, directory, 'Data');
  const [file] = fs.readdirSync(dataDirectory).filter((name) => !name.endsWith('.json'));
  if (!file) return { skipped: directory, reason: 'No sticker file was downloaded.' };
  const record = stickerRecord(resource, directory, file, rename);
  const to = path.join(library, record.file);
  const destination = path.dirname(to);
  fs.mkdirSync(destination, { recursive: true });
  const from = path.join(dataDirectory, file);
  const bytes = fs.statSync(from).size;
  const before = previous.get(record.id);
  const sha256 = unchanged(before, to, bytes) ? before.sha256 : await copyWithHash(from, to);
  const thumbnail = path.join(source, directory, 'thumbnail.png');
  const hasThumbnail = fs.existsSync(thumbnail);
  if (hasThumbnail) fs.copyFileSync(thumbnail, path.join(destination, 'thumbnail.png'));
  return {
    ...record,
    thumbnail: hasThumbnail ? `${path.posix.dirname(record.file)}/thumbnail.png` : undefined,
    bytes,
    sha256,
  };
}

async function importAll(directories) {
  const results = [];
  let next = 0;
  async function worker() {
    while (next < directories.length) {
      const directory = directories[next++];
      results.push(await importSticker(directory));
      if (results.length % 100 === 0) console.log(`${results.length}/${directories.length}`);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  return results;
}

const directories = fs
  .readdirSync(source, { withFileTypes: true })
  .filter(
    (entry) => entry.isDirectory() && fs.existsSync(path.join(source, entry.name, 'resinfo.json')),
  )
  .map((entry) => entry.name)
  .sort();
fs.mkdirSync(library, { recursive: true });
const results = await importAll(directories);
const stickers = results
  .filter((entry) => !entry.skipped)
  .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
const skipped = results.filter((entry) => entry.skipped);
const categories = stickerCategories(JSON.parse(read(categoryFile)), stickers, rename);
fs.writeFileSync(catalogFile, JSON.stringify({ version: 1, categories, stickers }, null, 1) + '\n');
console.log(`Imported ${stickers.length} stickers into ${library}; skipped ${skipped.length}.`);
for (const entry of skipped) console.log(`Skipped ${entry.skipped}: ${entry.reason}`);
