// Fits a stage's script-computed target size to the RenderStage geometry forms:
// output size, a uniform `scale`, or a fixed landscape `size` that flips for portrait.
import { evaluate } from './ir-eval.mjs';
import { unsupported } from './values.mjs';

const resolutions = [
  [1920, 1080],
  [1280, 720],
  [3840, 2160],
  [1080, 1920],
  [720, 1280],
];

function measure(size) {
  return resolutions.map(([width, height]) => {
    const uniforms = { originalResolution: [width, height] };
    const w = Math.trunc(evaluate(size.w, uniforms));
    const h = Math.trunc(evaluate(size.h, uniforms));
    if (!(w >= 1 && h >= 1 && w <= 7680 && h <= 7680))
      throw unsupported('unsupported-script:stage-size');
    return { width, height, w, h };
  });
}

export function fitSize(size) {
  if (!size) return {};
  const samples = measure(size);
  if (samples.every(({ width, height, w, h }) => w === width && h === height)) return {};
  const [first] = samples;
  for (const scale of [first.w / first.width, first.h / first.height]) {
    const matches = samples.every(
      ({ width, height, w, h }) =>
        w === Math.max(1, Math.floor(width * scale)) &&
        h === Math.max(1, Math.floor(height * scale)),
    );
    if (matches) return { scale };
  }
  const landscape = [first.w, first.h];
  const fixed = samples.every(({ width, height, w, h }) =>
    width > height
      ? w === landscape[0] && h === landscape[1]
      : w === landscape[1] && h === landscape[0],
  );
  if (fixed) return { size: landscape };
  throw unsupported('unsupported-script:stage-size');
}
