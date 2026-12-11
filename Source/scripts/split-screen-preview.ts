// Browser harness for split-screen-preview-test.mjs: draws two masked cells with
// the production compositor and exposes pixel reads. Red covers the left half;
// blue slides in from the right edge over the first second (as in the export test).
import { Compositor } from '../src/features/preview/Compositor';
import { defaults, type MaskKey, type RenderClip, type RenderPlan } from '../src/types';

function solid(color: string) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [160, 90];
  const context = canvas.getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, 160, 90);
  // The fragment keeps the data URL valid while marking it as a still image.
  return `${canvas.toDataURL('image/png')}#.png`;
}
const rectangle = (left: number, right: number): [number, number][][] => [
  [
    [left, 0],
    [right, 0],
    [right, 1],
    [left, 1],
  ],
];
function cell(id: string, color: string, keys: MaskKey[], x: number): RenderClip {
  return {
    clip: {
      id,
      mediaId: id,
      name: id,
      start: 0,
      duration: 60,
      sourceIn: 0,
      link: null,
      audioEnabled: false,
      props: { ...defaults, x, mask: { keys } },
      title: null,
      transition: null,
    },
    trackId: id,
    kind: 'video',
    source: solid(color),
    width: 160,
    height: 90,
    audible: false,
    previewReady: true,
  } as unknown as RenderClip;
}
const plan = {
  width: 320,
  height: 180,
  fps: { num: 30, den: 1 },
  duration: 60,
  clips: [
    cell('red', '#ff0000', [{ at: 0, opacity: 1, paths: rectangle(0, 0.5) }], -80),
    cell(
      'blue',
      '#0000ff',
      [
        { at: 0, opacity: 1, paths: rectangle(1, 1.5) },
        { at: 1, opacity: 1, paths: rectangle(0.5, 1) },
      ],
      80,
    ),
  ],
} as unknown as RenderPlan;

const canvas = document.getElementById('preview') as HTMLCanvasElement;
const compositor = new Compositor(canvas);
declare global {
  interface Window {
    pixelAt: (frame: number, x: number, y: number) => Promise<number[]>;
  }
}
/** RGB at canvas pixel (x, y from the top) after drawing `frame`. */
window.pixelAt = async (frame, x, y) => {
  for (let attempt = 0; attempt < 50; attempt++) {
    compositor.draw(plan, frame, { playing: false, muted: true, volume: 0, quality: 180 });
    const gl = compositor.gl;
    const pixel = new Uint8Array(4);
    gl.readPixels(x, canvas.height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const loaded = [...compositor.players.values()].every(
      (p) => p.el instanceof HTMLImageElement && p.el.complete && p.el.naturalWidth > 0,
    );
    if (loaded && compositor.players.size === 2) return [...pixel.slice(0, 3)];
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw Error('Preview media did not load');
};
