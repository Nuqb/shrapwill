// Draws frames of the agent's draft off screen and reads them as small JPEGs for the
// agent (only with footage access). The user's player is left alone.
import { Compositor } from '../preview/Compositor';
import type { RenderPlan } from '../../types';

const MAX_EDGE = 768;
/** How long one frame may take to load its media before it is captured as it is. */
const FRAME_LIMIT = 2500;
/** A frame counts as ready once it has stopped changing for this long. */
const STEADY = 300;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A canvas's picture as a base64 JPEG without the data URL prefix; undefined if empty. */
function captureCanvas(source: HTMLCanvasElement): string | undefined {
  if (!source.width || !source.height) return undefined;
  const scale = Math.min(1, MAX_EDGE / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
}

/** Draws `frame` until its media has loaded and the picture stops changing. */
async function drawSettled(
  compositor: Compositor,
  plan: RenderPlan,
  frame: number,
  quality: number,
) {
  const options = { playing: false, muted: true, volume: 0, quality };
  const end = performance.now() + FRAME_LIMIT;
  let seen = -1;
  let steadySince = performance.now();
  while (performance.now() < end) {
    compositor.draw(plan, frame, options);
    if (compositor.dirty !== seen) {
      seen = compositor.dirty;
      steadySince = performance.now();
    } else if (performance.now() - steadySince >= STEADY) return;
    await pause(60);
  }
}

/** Pictures of the given frames of `plan`, in order; frames that fail are left out. */
export async function captureFrames(
  plan: RenderPlan,
  frames: number[],
  options: { quality: number; signal: AbortSignal },
): Promise<{ frame: number; image: string }[]> {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const compositor = new Compositor(canvas);
  const pictures: { frame: number; image: string }[] = [];
  try {
    for (const frame of frames) {
      if (options.signal.aborted) break;
      await drawSettled(compositor, plan, frame, options.quality);
      const image = captureCanvas(canvas);
      if (image) pictures.push({ frame, image });
    }
  } finally {
    compositor.destroy();
  }
  return pictures;
}
