// Frame-timing cases shared by the preview (vitest) and native helper parity tests. Each
// case's expected frames come from the translator's own evaluation (ir-eval.mjs).
import { evaluate } from './ir-eval.mjs';
import { binary, call, construct, convert, float, int, select, swizzle, uniform } from './ir.mjs';
import { serializeExpression } from './sequence-timing.mjs';

const time = uniform('u_global_time');
const total = uniform('u_total_time');
const rate = uniform('u_frame_rate');
const resolution = uniform('originalResolution', 'vec2');
const frames = (node) => convert(call('floor', [node]), 'int');

/** Expression trees in the form recipes store them. */
export const expressions = [
  // Rate-locked index wrapped by an integer modulo.
  binary('%', frames(binary('*', time, float(24))), int(10)),
  // Eased progress through the sequence (the host's KeySpline curve).
  frames(
    binary(
      '*',
      call('KeySpline', [
        construct('vec4', [float(0.42), float(0), float(0.58), float(1)]),
        binary('/', time, total),
      ]),
      float(19),
    ),
  ),
  // Hold, then play from a third of the clip, with integer division.
  select(
    binary('<', time, binary('/', total, float(3))),
    int(0),
    binary('/', frames(binary('*', binary('-', time, binary('/', total, float(3))), rate)), int(2)),
  ),
  // Portrait/landscape choice from the output size and a mirrored ping-pong.
  select(
    binary('>', swizzle(resolution, 'x'), swizzle(resolution, 'y')),
    frames(
      call('abs', [binary('-', call('mod', [binary('*', time, float(12)), float(16)]), float(8))]),
    ),
    int(3),
  ),
].map(serializeExpression);

/** Clip clocks the cases are sampled at (progress, seconds, frame rate, output size). */
export const clocks = [
  ...Array.from({ length: 31 }, (_, i) => ({
    progress: i / 30,
    duration: 2,
    fps: 30,
    width: 1920,
    height: 1080,
  })),
  ...Array.from({ length: 26 }, (_, i) => ({
    progress: i / 25,
    duration: 3.2,
    fps: 25,
    width: 1080,
    height: 1920,
  })),
];

/** The translator's frame for an expression at a clock (with the hosts' microsecond nudge). */
export function referenceFrame(expression, count, clock) {
  let index;
  try {
    index = Math.trunc(
      Number(
        evaluate(expression, {
          u_global_time: clock.progress * clock.duration + 1e-6,
          u_total_time: clock.duration,
          u_frame_rate: clock.fps,
          originalResolution: [clock.width, clock.height],
        }),
      ),
    );
  } catch {
    return 0;
  }
  return Number.isFinite(index) ? Math.min(count - 1, Math.max(0, index)) : 0;
}
