// Resolves a design's media layers to files, orders color/matte pairs and stores them.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { writeBlob } from '../source-pack/index.mjs';
import { orderPair, probeMedia } from './media.mjs';

const VISUAL = /^(mp4|mov|webm|mkv|avi|flv|png|jpg|jpeg|bmp|gif)$/;
const extension = (file) => path.extname(file).slice(1).toLowerCase();

/** A stored design path: JSON paths start at the downloads folder, XML ones at Data/. */
function locate(file, directory) {
  const candidates = [
    path.join(path.dirname(directory), file),
    path.join(directory, 'Data', file),
    path.join(directory, 'Data', path.basename(file)),
  ];
  return candidates.find(
    (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
  );
}

function files(layer, directory) {
  const media = layer.media;
  const stored = media.candidates ?? [media.file, media.alpha].filter(Boolean);
  return stored.map((file) => ({ file, found: locate(file, directory) }));
}

/** Placeholder references let dry runs validate templates without hashing gigabytes. */
async function blob(file, { dryRun, root }) {
  if (dryRun)
    return { sha256: createHash('sha256').update(file).digest('hex'), ext: extension(file) };
  return writeBlob(file, extension(file), { root });
}

function measure(found, tools) {
  if (found.length === 2) return orderPair(found, tools);
  const probe = probeMedia(found[0], tools);
  return { color: found[0], probe };
}

/** Measurements depend only on the files, so an optional cache keyed by path, size and time is safe. */
function inspect(found, { tools, mediaCache }) {
  if (!mediaCache) return measure(found, tools);
  const key = found
    .map((file) => `${file}|${fs.statSync(file).size}|${fs.statSync(file).mtimeMs}`)
    .join('\n');
  if (!mediaCache.has(key)) mediaCache.set(key, measure(found, tools));
  return mediaCache.get(key);
}

async function resolveLayer(layer, directory, options) {
  const listed = files(layer, directory);
  const missing = listed.find((item) => !item.found);
  if (missing) return { error: `missing media ${path.basename(missing.file)}` };
  const types = listed.map((item) => extension(item.found));
  if (types.includes('json')) return { error: 'vector animation layer' };
  if (types.every((type) => !VISUAL.test(type))) return { skip: true, issue: 'sound layer' };
  if (types.some((type) => !VISUAL.test(type))) return { error: `media type ${types.join('/')}` };
  if (layer.media.sequence) return { error: 'image sequence' };
  // VP8 and VP9 WebM both decode with alpha; gray and green mattes both render opaque.
  const pair = inspect(
    listed.map((item) => item.found),
    options,
  );
  return {
    video: await blob(pair.color, options),
    ...(pair.matte ? { alpha: await blob(pair.matte, options) } : {}),
    width: pair.probe.width,
    height: pair.probe.height,
    duration: pair.probe.duration,
    issues: [],
  };
}

async function resolveTexture(texture, directory, options) {
  const found = locate(texture.file, directory);
  if (!found) return { error: `missing texture ${path.basename(texture.file)}` };
  const { width, height } = probeMedia(found, options.tools);
  return { image: await blob(found, options), width, height };
}

/** Map of text texture -> {image, width, height} or {error}, for every textured text layer. */
export async function resolveTextures(design, directory, options) {
  const resolved = new Map();
  const textures = design.layers
    .filter((layer) => layer.kind === 'text' && layer.text)
    .flatMap((layer) => [
      layer.text.texture,
      ...layer.text.runs.map((run) => run.texture),
      ...(layer.text.extras ?? []).map((extra) => extra.style.texture),
    ]);
  for (const texture of textures) {
    if (!texture || resolved.has(texture)) continue;
    try {
      resolved.set(texture, await resolveTexture(texture, directory, options));
    } catch (error) {
      resolved.set(texture, {
        error: `unreadable texture: ${String(error.message).split('\n')[0]}`,
      });
    }
  }
  return resolved;
}

/** Map of media layer -> resolved media ({video, alpha?, ...}, {error} or {skip}). */
export async function resolveMedia(design, directory, options) {
  const resolved = new Map();
  for (const layer of design.layers.filter((item) => item.kind === 'media')) {
    try {
      resolved.set(layer, await resolveLayer(layer, directory, options));
    } catch (error) {
      resolved.set(layer, { error: `unreadable media: ${String(error.message).split('\n')[0]}` });
    }
  }
  return resolved;
}
