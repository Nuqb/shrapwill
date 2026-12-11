// Content-pack media store for imported recipes: original media (native export), bounded
// lossy playback frames, covers and provenance files are written as {sha256, ext} blobs in
// the external pack, never into the repository.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractFrames, video } from './source-media-transitions.mjs';
import { writeBlobSync } from './source-pack/index.mjs';

/** Playback frames: at most 120 evenly spaced frames, longest side 1280, lossy WebP q90. */
export const playbackFrameOptions = Object.freeze({ maxFrames: 120, maxSide: 1280, quality: 90 });

function playbackFrames(root, file, options) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'shrapwill-pack-frames-'));
  try {
    return extractFrames(file, temporary, options).map((frame) =>
      writeBlobSync(frame, 'webp', { root }),
    );
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

/**
 * `asset`, `source` and `cover` store files as they are; `frames` stores playback frames;
 * `video` returns a video texture group ({files, browserFrames, ...probe}).
 */
export function packStore(root, frameOptions = playbackFrameOptions) {
  const put = (file) => writeBlobSync(file, path.extname(file), { root });
  const store = {
    asset: put,
    cover: put,
    frames: (file, info) =>
      playbackFrames(root, file, { ...frameOptions, frameCount: info.frameCount }),
    source: (file, role) => ({ role, ...put(file) }),
    video: (file) => video(file, store),
  };
  return store;
}
