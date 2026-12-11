// Chooses which frame of a recipe image sequence or video is shown at a clip time. The
// native renderer (scripts/transition-gpu/TextureTiming.cs) follows the same rules.
import {
  evaluateExpression,
  validateExpression,
  type ExpressionClock,
  type ExpressionNode,
} from './FrameExpression';

export type TimedTexture = {
  timing?: string;
  frame?: number;
  span?: number;
  fps?: number;
  loop?: boolean;
  expression?: unknown;
  frameCount?: number;
};
/** Clip clock: progress through the clip, its length in seconds, frame rate and size. */
export type TextureClock = Omit<ExpressionClock, 'time'> & { progress: number };

const checked = new WeakSet<object>();
function expressionIndex(expression: unknown, clock: TextureClock) {
  if (!checked.has(expression as object)) {
    validateExpression(expression);
    checked.add(expression as object);
  }
  // Clip times sit on exact frame boundaries; a microsecond keeps both hosts on the same side.
  const time = clock.progress * clock.duration + 1e-6;
  return Math.trunc(evaluateExpression(expression as ExpressionNode, { ...clock, time }));
}

/** Legacy lightning schedule: frames at the host rate after a quarter of the clip. */
function lightningIndex(count: number, { progress, duration, fps }: TextureClock) {
  let frame = Math.max(
    0,
    Math.floor(progress * duration * fps + 0.0001) - Math.floor(0.25 * duration * fps + 0.0001),
  );
  if (duration > 3) frame = Math.floor((frame * 75) / (duration * fps));
  return frame % count;
}

function scheduledIndex(group: TimedTexture, count: number, clock: TextureClock) {
  if (group.frame !== undefined) return group.frame;
  switch (group.timing) {
    case 'expression':
      return expressionIndex(group.expression, clock);
    case 'fps': {
      const frame = Math.floor(clock.progress * clock.duration * group.fps! + 0.0001);
      return group.loop ? frame % count : frame;
    }
    case 'lightning':
      return lightningIndex(count, clock);
    case 'progress':
      return Math.floor(clock.progress * (group.span ?? count));
    default:
      return Math.floor(clock.progress * count);
  }
}

/** Index among the group's `count` original frames at `clock`, held at the ends. */
export function textureFrame(group: TimedTexture, count: number, clock: TextureClock) {
  const index = scheduledIndex(group, count, clock);
  return Number.isFinite(index) ? Math.min(count - 1, Math.max(0, index)) : 0;
}

/** True when the group's frame follows its own schedule rather than the clip progress. */
export const scheduledTiming = (group: TimedTexture) =>
  group.frame !== undefined || ['expression', 'fps', 'progress'].includes(group.timing ?? '');

/**
 * Loaded frame for original frame `index` when `loaded` playback frames keep every n-th of
 * `count` originals (all of them, or every 2nd, 3rd, ... for long videos). The decoder may
 * yield a frame fewer than the probed count, so the stride is rounded, not ceiled.
 */
export function loadedFrame(index: number, count: number, loaded: number) {
  const stride = Math.max(1, Math.round(count / loaded));
  return Math.min(loaded - 1, Math.floor(index / stride));
}
