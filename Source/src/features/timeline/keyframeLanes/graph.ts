// Value and speed curves for the keyframe graph rows, sampled only across the part
// of the clip that is on screen so long clips at high zoom stay cheap to draw.
import type { Keyframe } from '../../../types';
import { valueAt } from '../../preview/keyframes';

export const GRAPH_PAD = 7;
/** Pixels between graph samples. */
const STEP = 3;

/** Lowest and highest value over the clip, overshoot included; never a zero span. */
export function valueRange(keys: Keyframe[], length: number) {
  const values = keys.map((k) => k.value);
  for (let n = 0; n <= 64; n++) values.push(valueAt(keys, (n / 64) * length) ?? 0);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const span = high - low;
  return span > 1e-9 ? { low, high } : { low: low - 1, high: high + 1 };
}

/** Speed (value change per second) at clip-local `at`, from a short central difference. */
function speedAt(keys: Keyframe[], at: number, dt: number) {
  return Math.abs(((valueAt(keys, at + dt) ?? 0) - (valueAt(keys, at - dt) ?? 0)) / (2 * dt));
}

/** The highest speed over the clip, for scaling the speed graph. */
export function topSpeed(keys: Keyframe[], length: number) {
  const dt = Math.max(1e-3, length / 400);
  let top = 0;
  for (let n = 0; n <= 200; n++) top = Math.max(top, speedAt(keys, (n / 200) * length, dt));
  return top || 1;
}

export interface GraphFrame {
  /** Visible lane pixels to sample, relative to the clip start. */
  from: number;
  to: number;
  /** Pixels per clip-local second. */
  pps: number;
  height: number;
}

/** SVG path of the value (or speed) curve across the visible part of the clip. */
export function graphPath(
  keys: Keyframe[],
  frame: GraphFrame,
  mode: 'value' | 'speed',
  scale: { low: number; high: number },
) {
  const inner = frame.height - 2 * GRAPH_PAD;
  const dt = Math.max(1e-3, STEP / frame.pps / 2);
  const points: string[] = [];
  for (let x = frame.from; x <= frame.to + STEP - 1e-6; x += STEP) {
    const px = Math.min(x, frame.to);
    const at = px / frame.pps;
    const v = mode === 'value' ? (valueAt(keys, at) ?? 0) : speedAt(keys, at, dt);
    const y = GRAPH_PAD + (1 - (v - scale.low) / (scale.high - scale.low)) * inner;
    points.push(`${px.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.length > 1 ? `M${points.join('L')}` : '';
}

/** Vertical position of a value on the value graph. */
export const valueY = (value: number, height: number, scale: { low: number; high: number }) =>
  GRAPH_PAD + (1 - (value - scale.low) / (scale.high - scale.low)) * (height - 2 * GRAPH_PAD);
