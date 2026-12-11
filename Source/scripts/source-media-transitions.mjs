import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { hash, read, decoded, downloads, installation } from './source-resources.mjs';
import { stage } from './source-stage-kernels.mjs';
import { videoOverlayLayout, videoOverlayProgram } from './source-video-overlay.mjs';
const indexFile = path.resolve(import.meta.dirname, '../docs/imported-video-frames.json');
const frameIndex = fs.existsSync(indexFile) ? JSON.parse(read(indexFile)) : {};
const binaries = path.resolve(import.meta.dirname, '../src-tauri/binaries');
// Overrides allow import scripts to use an installed copy when the repository holds LFS pointers.
export const mediaTools = {
  ffmpeg: process.env.SHRAPWILL_FFMPEG || path.join(binaries, 'ffmpeg-x86_64-pc-windows-msvc.exe'),
  ffprobe:
    process.env.SHRAPWILL_FFPROBE || path.join(binaries, 'ffprobe-x86_64-pc-windows-msvc.exe'),
};
export const maxVideoFrames = 600;

/** FFmpeg `-vf` arguments: every `step`-th frame, scaled so the longest side is <= maxSide. */
export function frameFilter({ step = 1, maxSide } = {}) {
  const filters = [];
  if (step > 1) filters.push(`select='not(mod(n\\,${step}))'`);
  if (maxSide)
    filters.push(
      `scale=w='min(${maxSide},iw)':h='min(${maxSide},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`,
    );
  if (!filters.length) return [];
  return ['-vf', filters.join(','), ...(step > 1 ? ['-fps_mode', 'passthrough'] : [])];
}

/** WebP encoder arguments: lossless by default, or lossy at `quality` (0-100). */
export function webpArguments(quality) {
  return quality === undefined
    ? ['-c:v', 'libwebp', '-lossless', '1', '-compression_level', '4']
    : ['-c:v', 'libwebp', '-lossless', '0', '-quality', String(quality), '-compression_level', '4'];
}

/**
 * Decodes every frame (or an evenly spaced subset of at most maxFrames) to WebP. Frames
 * are lossless unless `quality` is given; `maxSide` bounds the longest side.
 */
export function extractFrames(
  file,
  directory,
  { frameCount, maxFrames = Infinity, quality, maxSide } = {},
) {
  fs.mkdirSync(directory, { recursive: true });
  const step = frameCount > maxFrames ? Math.ceil(frameCount / maxFrames) : 1;
  execFileSync(
    mediaTools.ffmpeg,
    [
      ...['-v', 'error', '-y', '-threads', '2', '-i', file, '-an'],
      ...frameFilter({ step, maxSide }),
      ...['-pix_fmt', 'bgra', ...webpArguments(quality)],
      path.join(directory, '%04d.webp'),
    ],
    { windowsHide: true, timeout: 300000 },
  );
  return fs
    .readdirSync(directory)
    .sort()
    .map((name) => path.join(directory, name));
}

function browserFrames(file, target) {
  const key = hash(fs.readFileSync(file));
  if (frameIndex[key]?.every((name) => fs.existsSync(path.join(target, 'assets', name))))
    return frameIndex[key];
  const temporary = path.resolve(import.meta.dirname, '../../QA/imported-video-frames', key);
  const frames = extractFrames(file, temporary).map((frame) => asset(frame, target));
  frameIndex[key] = frames;
  fs.writeFileSync(indexFile, JSON.stringify(frameIndex, null, 2) + '\n');
  return frames;
}

function copy(file, target, kind) {
  const bytes = fs.readFileSync(file),
    sourceFile = kind + path.extname(file);
  fs.writeFileSync(path.join(target, 'originals', sourceFile), bytes);
  return { sourceFile, sourceHash: hash(bytes) };
}
function asset(file, target) {
  const bytes = fs.readFileSync(file),
    name = hash(bytes) + path.extname(file).toLowerCase();
  fs.writeFileSync(path.join(target, 'assets', name), bytes);
  return name;
}
function probeStream(file, extra = []) {
  return JSON.parse(
    execFileSync(
      mediaTools.ffprobe,
      [
        ...['-v', 'error', ...extra, '-select_streams', 'v:0', '-show_entries'],
        ...['stream=width,height,r_frame_rate,nb_frames,nb_read_frames', '-of', 'json', file],
      ],
      { windowsHide: true, timeout: 120000 },
    ),
  ).streams[0];
}
export function probeVideo(file) {
  let info = probeStream(file);
  // FLV/MOV containers without a frame count are counted by decoding once.
  if (!info.nb_frames && info.width * info.height <= 3840 * 2160) {
    info = probeStream(file, ['-count_frames']);
    info.nb_frames = info.nb_read_frames;
  }
  const [num, den] = info.r_frame_rate.split('/').map(Number);
  if (
    !Number(info.nb_frames) ||
    Number(info.nb_frames) > maxVideoFrames ||
    info.width * info.height > 3840 * 2160
  )
    throw Error('Unbounded transition video');
  return {
    width: info.width,
    height: info.height,
    fps: num / den,
    frameCount: Number(info.nb_frames),
  };
}
/** Repository store: bundled assets and original copies, used by already shipped recipes. */
function repositoryStore(target) {
  return {
    asset: (file) => asset(file, target),
    frames: (file) => browserFrames(file, target),
  };
}
/**
 * `store.asset(file)` returns the texture file reference and `store.frames(file, info)` the
 * playback frame references; the content-pack store returns {sha256, ext} references.
 */
export function video(file, store) {
  const info = probeVideo(file);
  return {
    files: [store.asset(file)],
    format: 'video',
    browserFrames: store.frames(file, info),
    ...info,
  };
}
function alphaTransition(entry, file, store) {
  const kernel = path.join(
    installation,
    'resources/wfx_effect/plugin/AlphaTransition/AlphaTransition.frag',
  );
  return {
    textures: [{ files: [store.asset(file)] }],
    body: decoded(kernel).replace(/PREFIX\(progress\)/g, '(u_global_time/u_total_time)'),
    preamble: '',
    sources: [store.source(kernel, 'alpha-kernel')],
    adaptations: ['compiled original image mask recipe with the recovered alpha kernel'],
  };
}
/**
 * Imports a media-only transition (image mask or packed video layers) into the content
 * pack `store` ({asset, frames, source}). Returns undefined for non-media definitions.
 */
export function importMediaTransition(entry, all, store) {
  const xml = all.find((file) => path.basename(file).toLowerCase() === 'filter.xml');
  if (!xml) return;
  const definition = read(xml);
  const image = definition.match(/<ImageFile>([^<]+)<\/ImageFile>/)?.[1];
  let program;
  if (image && /<ImageAlphaTrans>/.test(definition)) {
    const file = all.find((item) => path.basename(item).toLowerCase() === image.toLowerCase());
    if (!file) throw Error(`Missing original mask ${image}`);
    program = alphaTransition(entry, file, store);
  } else if (/<VideoOverlay>/.test(definition)) {
    const layout = videoOverlayLayout(definition, all);
    if (layout.status) throw Error(layout.status);
    program = videoOverlayProgram(layout, { sceneInputs: 2, store });
  } else return;
  return {
    kind: entry.kind,
    name: entry.name,
    status: 'shader',
    sourceType: 'media-recipe',
    params: ['global_time', 'total_time'],
    defaults: {},
    sceneInputs: 2,
    ...program,
    sources: [store.source(xml, 'definition'), ...program.sources],
  };
}
export function importMetallic(entry, all, target) {
  if (entry.kind !== 'local_metallic_silver_grace_09') return;
  const box = path.join(downloads, 'transition/2_Box_Turn_1/Data/Box Turn 1.frag');
  const movie = all.find((file) => file.endsWith('Golden Transition 09.mp4'));
  if (!movie || !fs.existsSync(box))
    throw Error('Missing original Metallic Silver graph dependency');
  const sources = all
    .filter((file) => /\.(?:effect|frag)$/.test(file) || path.basename(file) === 'project.json')
    .map((file, i) => copy(file, target, entry.kind + '-graph-' + i));
  const blendDirectory = path.join(downloads, 'filter/3_Allpurpose_BlendMode/Data');
  for (const extension of ['frag', 'conf', 'effect'])
    sources.push(
      copy(
        path.join(blendDirectory, 'Allpurpose BlendMode.' + extension),
        target,
        entry.kind + '-blend',
      ),
    );
  const body =
    `vec4 unpackOverlay(vec2 uv){return vec4(INPUT2(vec2(uv.x,.5+uv.y*.5)).rgb,INPUT2(vec2(uv.x,uv.y*.5)).g);}\n#undef INPUT2\n#define INPUT2(p) unpackOverlay(p)\n` +
    decoded(path.join(blendDirectory, 'Allpurpose BlendMode.frag'));
  return {
    kind: entry.kind,
    name: entry.name,
    ...copy(box, target, entry.kind),
    sources,
    status: 'shader',
    sourceType: 'original-node-graph',
    body: decoded(box),
    preamble: '',
    inputs: ['INPUT1', 'INPUT2'],
    params: [],
    defaults: {},
    sceneInputs: 2,
    textures: [{ ...video(movie, repositoryStore(target)), timing: 'integer-fps' }],
    passes: [
      stage(decoded(box), [0, 1]),
      stage(body, [-1, 2], {
        Premultiplied: '1',
        Blend: '0',
        OverlayOpacity: '100',
        Opacity: '100',
        TexWidth: '1920',
        TexHeight: '1080',
      }),
    ],
    adaptations: [
      'compiled original Box Turn 1 and packed video normal-blend node graph into local GPU stages',
    ],
  };
}
