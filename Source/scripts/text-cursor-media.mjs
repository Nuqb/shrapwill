import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { read, decoded } from './source-resources.mjs';
import { readManifest, writeBlobSync } from './source-pack/store.mjs';
import { probeVideo } from './source-media-transitions.mjs';

const writers = new Set([
  '8d8654994feb7e5d4d63758452414b20a54f8d1c7b1b6457b0c882e83973c2ff',
  '0e94fdd69182e1dcac0242545e3668963042b849aa6d05ca9d793d0d45ef290f',
  '9356c1ec79c67819ae6f723d5528644910187d9938d3e5d6441a2ae7ff4672f7',
  '0428e07f669fd27467b46618a1494c6476caef00310d4d0c3ae7ad518f1dff8f',
  'e1b2c281a923116cda6c073be0b96049036c4d2d448a045ab2522eb1b9f567ed',
]);
const media = new Map();
// The four built-in cursor programs ship their glyph artwork in the entrance
// swatches. The first frame contains only the cursor, on opaque black.
export function builtinCursor(animation, source, root, direction) {
  const match = /^Char_Cursor_(?:Reveal_)?0([1-4])$/i.exec(animation?.stringParam ?? '');
  if (!match) return;
  const folder = [
    '27_Typing_Cursor_1',
    '27_Typing_Cursor_2',
    '27_text_in_Typing_Cursor_3',
    '27_text_in_Typing_Cursor_4',
  ][Number(match[1]) - 1];
  const file = path.join(source, folder, 'previewVideo.mp4');
  const ffmpeg = path.resolve(import.meta.dirname, '../../App/ffmpeg.exe');
  const side = 160;
  const rgb = execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-ss',
      '0.04',
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      'scale=160:160',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { windowsHide: true },
  );
  let left = side,
    right = -1;
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const i = (y * side + x) * 3;
      if (Math.max(rgb[i], rgb[i + 1], rgb[i + 2]) > 40) {
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
  if (right < left || right - left > side / 4) throw Error('Unexpected cursor swatch ' + folder);
  const width = right - left + 3,
    height = Math.round(side * 0.3);
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = ((y + (side - height) / 2) * side + x + left - 1) * 3,
        k = (y * width + x) * 4;
      const alpha = Math.max(rgb[i], rgb[i + 1], rgb[i + 2]);
      if (alpha < 10) continue;
      for (let c = 0; c < 3; c++) pixels[k + c] = Math.round((rgb[i + c] * 255) / alpha);
      pixels[k + 3] = alpha;
    }
  const png = execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      width + 'x' + height,
      '-i',
      'pipe:0',
      '-frames:v',
      '1',
      '-f',
      'image2pipe',
      '-c:v',
      'png',
      'pipe:1',
    ],
    { input: pixels, windowsHide: true },
  );
  const ref = writeBlobSync(png, 'png', { root });
  return {
    media: ref.sha256,
    frames: [ref.sha256],
    aspect: width / height,
    scale: 1,
    offset: direction === 'out' ? 0.6 : -0.2,
    reverse: direction === 'out',
    linear: true,
    perChar: false,
    loopMedia: false,
    outgoing: direction === 'out',
  };
}
function frames(file, root) {
  const hash = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (!media.has(root))
    media.set(
      root,
      new Map(
        readManifest('motions', { root })
          .entries.filter((e) => e.cursor?.media?.length)
          .map((e) => [e.cursor.media, e.cursor]),
      ),
    );
  const cache = media.get(root);
  const old = cache.get(hash);
  if (old) return { media: hash, frames: old.frames, aspect: old.aspect };
  const { width, height, frameCount } = probeVideo(file);
  if (height % 2 || frameCount > 512)
    throw Error('Unsupported cursor matte dimensions or duration: ' + file);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shrapwill-text-cursor-'));
  try {
    const ffmpeg = path.resolve(import.meta.dirname, '../../App/ffmpeg.exe');
    execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        '-i',
        file,
        '-filter_complex',
        '[0:v]split=2[c][m];[c]crop=iw:ih/2:0:0,format=rgb24[color];[m]crop=iw:ih/2:0:ih/2,format=gray[matte];[color][matte]alphamerge',
        '-threads',
        '2',
        path.join(dir, '%05d.png'),
      ],
      { windowsHide: true },
    );
    const result = {
      media: hash,
      aspect: width / (height / 2),
      frames: fs
        .readdirSync(dir)
        .sort()
        .map((n) => writeBlobSync(path.join(dir, n), 'png', { root }).sha256),
    };
    if (result.frames.length !== frameCount) throw Error('Missing cursor frames: ' + file);
    cache.set(hash, result);
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
export function textCursor(effect, index, root, direction) {
  const def = index.get(effect.id.toUpperCase());
  if (!def || effect.paramMapList?.length) return;
  const file = path.join(def.dir, def.conf);
  if (!fs.existsSync(file)) return;
  const config = JSON.parse(read(file));
  if (!config.OPENGL_EFFECT || config.TEXTURES?.length !== 1) return;
  const script = decoded(path.join(def.dir, config.OPENGL_EFFECT))
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
    .replace(/\s+/g, '');
  if (!writers.has(createHash('sha256').update(script).digest('hex'))) return;
  const p = Object.fromEntries(config.PARAMS.map((v) => [v.NAME, v.DEFAULT]));
  for (const item of effect.paramList ?? [])
    if (item.fxParam?.valid !== false && Number.isFinite(item.fxParam?.unValue))
      p[item.name] = item.fxParam.unValue;
  return {
    ...frames(path.join(def.dir, path.basename(config.TEXTURES[0].FILE)), root),
    scale: p.Scale / 55,
    offset: (p.Offset + (direction === 'out' ? 10 : 0)) / 150,
    reverse: p.Invert === 1,
    linear: p.LinearMode === 1,
    perChar: p.CharMode === 1,
    loopMedia: p.LoopMode === 1,
    outgoing: direction === 'out',
  };
}
