// Cached video probing for sequence sizes. The cache lives in the QA folder (git-ignored)
// and is keyed by path, size and modification time; original media is only read.
import fs from 'node:fs';
import path from 'node:path';
import { probeVideo } from '../source-media-transitions.mjs';
import { qaDir } from '../test-support/paths.mjs';
import { unsupported } from './values.mjs';

const cacheFile = path.join(qaDir, 'source-script', 'video-probe.json');
let cache;
function load() {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  } catch {
    cache = {};
  }
  return cache;
}
/** Merges into the on-disk cache and replaces it atomically (parallel importers share it). */
export function saveProbeCache() {
  if (!cache) return;
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  } catch {
    // A missing or unreadable cache is rebuilt from this run's probes.
  }
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  const temporary = `${cacheFile}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({ ...saved, ...cache }));
  fs.renameSync(temporary, cacheFile);
}

/** {width, height, fps, frameCount} of a bounded video, or an unsupported error. */
export function videoInfo(file) {
  const entries = load();
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    throw unsupported('missing-texture');
  }
  const key = `${file}|${stat.size}|${stat.mtimeMs}`;
  if (!(key in entries)) {
    try {
      entries[key] = probeVideo(file);
    } catch (error) {
      entries[key] = { error: String(error.message).slice(0, 80) };
    }
  }
  if (entries[key].error) throw unsupported('unsupported-script:unbounded-video-texture');
  return entries[key];
}
export const videoFrameCount = (file) => videoInfo(file).frameCount;

/** Pixel size of a PNG or JPEG texture from its header. */
export function imageSize(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.readUInt32BE(0) === 0x89504e47)
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let at = 2; at < bytes.length - 9; ) {
      const marker = bytes[at + 1];
      const length = bytes.readUInt16BE(at + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
      at += 2 + length;
    }
  }
  throw unsupported('unsupported-script:texture-size');
}
