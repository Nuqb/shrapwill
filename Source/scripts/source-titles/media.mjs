// Media inspection through FFmpeg: size, length, and which file of a pair is the matte.
// Inputs are only read; frames are piped and never written to disk.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SAMPLE_WIDTH = 64;
const BRIGHT = 40;

export function mediaTools(ffmpeg) {
  const executable = ffmpeg || process.env.SHRAPWILL_TEST_FFMPEG || 'ffmpeg';
  const probe = path.join(
    path.dirname(executable),
    path.basename(executable).replace(/ffmpeg/i, 'ffprobe'),
  );
  return { ffmpeg: executable, ffprobe: fs.existsSync(probe) ? probe : 'ffprobe' };
}

/** {width, height, duration} of the first video stream. */
export function probeMedia(file, tools) {
  const output = execFileSync(
    tools.ffprobe,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height:format=duration',
      '-of',
      'json',
      file,
    ],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 20, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const data = JSON.parse(output);
  const stream = data.streams?.[0];
  if (!stream?.width || !stream?.height) throw Error('no video stream');
  return {
    width: stream.width,
    height: stream.height,
    duration: Number(data.format?.duration) || 0,
  };
}

/** RGB pixels of one small frame at `time` seconds. */
function samplePixels(file, time, tools) {
  return execFileSync(
    tools.ffmpeg,
    [
      '-v',
      'error',
      '-ss',
      String(Math.max(0, time)),
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      `scale=${SAMPLE_WIDTH}:-2,format=rgb24`,
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { windowsHide: true, maxBuffer: 1 << 22, stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

/**
 * How the bright pixels of a frame look: `gray` and `green` are the shares of bright pixels
 * that are neutral or green-only, which is how mattes are stored.
 */
export function pixelStats(pixels) {
  let bright = 0;
  let gray = 0;
  let green = 0;
  for (let i = 0; i + 2 < pixels.length; i += 3) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const high = Math.max(r, g, b);
    if (high < BRIGHT) continue;
    bright++;
    if (high - Math.min(r, g, b) < high * 0.12) gray++;
    else if (g === high && Math.max(r, b) < g * 0.35) green++;
  }
  return { bright, gray: bright ? gray / bright : 0, green: bright ? green / bright : 0 };
}

function matteStats(file, duration, tools) {
  const samples = [0.5, 0.3, 0.7].map((fraction) =>
    pixelStats(samplePixels(file, duration * fraction, tools)),
  );
  const bright = samples.reduce((sum, s) => sum + s.bright, 0) || 1;
  const weighted = (key) => samples.reduce((sum, s) => sum + s[key] * s.bright, 0) / bright;
  return { gray: weighted('gray'), green: weighted('green') };
}

/**
 * Orders a pair of files as {color, matte}. The matte is the file whose bright pixels are
 * neutral or green-only; the renderer reads either kind by its brightest channel.
 */
export function orderPair(files, tools) {
  const probes = files.map((file) => probeMedia(file, tools));
  const stats = files.map((file, index) => matteStats(file, probes[index].duration, tools));
  const score = (s) => s.gray + s.green;
  const matteIndex = score(stats[1]) >= score(stats[0]) ? 1 : 0;
  const colorIndex = 1 - matteIndex;
  return {
    color: files[colorIndex],
    matte: files[matteIndex],
    probe: probes[colorIndex],
    margin: Math.abs(score(stats[1]) - score(stats[0])),
  };
}
