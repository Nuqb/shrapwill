import { fpsOf } from '../../../types';
import { captureFrames } from '../frameCapture';
import { int, list, obj, readList } from './schema';
import { ToolError, type Capability } from './types';

const MAX_FRAMES = 6;

export const footageCapabilities: Capability[] = [
  {
    name: 'view_frames',
    domain: 'footage',
    footage: true,
    description: `Shows you the finished picture at up to ${MAX_FRAMES} timeline frames, as the player draws it (titles, effects and colour included). Use it to check framing, find shots or verify a change looks right.`,
    schema: obj({ frames: list(`Timeline frames, at most ${MAX_FRAMES}.`, int('Frame.')) }, [
      'frames',
    ]),
    risk: 'safe',
    reads: true,
    run: async (ctx, input) => {
      const frames = readList<number>(input, 'frames')
        .map(Number)
        .filter(Number.isFinite)
        .map((frame) => Math.max(0, Math.round(frame)))
        .slice(0, MAX_FRAMES);
      if (!frames.length) throw new ToolError('Give at least one frame.');
      const draft = await ctx.snapshot();
      if (!draft.render?.clips.length) throw new ToolError('The timeline has no picture to show.');
      const fps = fpsOf(draft.project.fps);
      const quality = ctx.editor().quality;
      const pictures = await captureFrames(draft.render, frames, { quality, signal: ctx.signal });
      if (!pictures.length) throw new ToolError('The frames could not be drawn.');
      const shown = pictures.map(({ frame }) => `frame ${frame} (${(frame / fps).toFixed(2)} s)`);
      return {
        text: `Pictures in order: ${shown.join(', ')}.`,
        images: pictures.map((p) => p.image),
      };
    },
  },
];
