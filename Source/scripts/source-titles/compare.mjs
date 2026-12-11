// Perceptual comparison of rendered title frames with the design's cover image via FFmpeg SSIM.
import { execFileSync, spawnSync } from 'node:child_process';

/** {width, height, color} of a cover: size and the median color of its four corners. */
export function coverInfo(file, tools) {
  const probe = execFileSync(
    tools.ffprobe,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0',
      file,
    ],
    { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const [width, height] = probe.trim().split(',').map(Number);
  const pixels = execFileSync(
    tools.ffmpeg,
    [
      '-v',
      'error',
      '-i',
      file,
      '-vf',
      'scale=2:2:flags=neighbor,format=rgb24',
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const channel = (offset) => [0, 3, 6, 9].map((i) => pixels[i + offset]).sort((a, b) => a - b)[1];
  const hex = [0, 1, 2].map((offset) => channel(offset).toString(16).padStart(2, '0')).join('');
  return { width, height, color: `0x${hex}` };
}

function ssimFrom(output) {
  const match = String(output).match(/All:([0-9.]+)/);
  return match ? Number(match[1]) : undefined;
}

/** SSIM of a transparent render composited over the cover's background color. */
export function ssimOver(render, cover, info, tools) {
  const size = `${info.width}x${info.height}`;
  const graph = `color=c=${info.color}:s=${size}[bg];[1:v]scale=${size},format=rgba[r];[bg][r]overlay=format=auto:shortest=1,format=yuv420p[a];[0:v]scale=${size},format=yuv420p[b];[a][b]ssim`;
  return ssimFrom(
    stderr(tools, ['-i', cover, '-i', render, '-filter_complex', graph, '-f', 'null', '-']),
  );
}

/** SSIM of the plain background against the cover: the score of drawing nothing. */
export function blankSsim(cover, info, tools) {
  const size = `${info.width}x${info.height}`;
  const graph = `color=c=${info.color}:s=${size},format=yuv420p[a];[0:v]scale=${size},format=yuv420p[b];[a][b]ssim`;
  return ssimFrom(
    stderr(tools, ['-i', cover, '-filter_complex', graph, '-frames:v', '1', '-f', 'null', '-']),
  );
}

function stderr(tools, args) {
  return spawnSync(tools.ffmpeg, ['-hide_banner', '-v', 'info', ...args], {
    windowsHide: true,
    encoding: 'utf8',
  }).stderr;
}
