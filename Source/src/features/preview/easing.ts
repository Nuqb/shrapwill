// Keyframe curves: named presets and hand-drawn (custom) curves. The core evaluates
// the same table in `crates/core/src/model/keyframes/easing.rs`; keep the names,
// numbers and formulas in step.
import type { CurveHandles, Keyframe, KeyframeEase } from '../../types';

export type CurveGroup = 'Basic' | 'Smooth' | 'Strong' | 'Overshoot' | 'Bouncy';

export interface CurvePreset {
  id: KeyframeEase;
  name: string;
  group: CurveGroup;
  /** Handles for curves that are a `cubic-bezier`; they can be reshaped by dragging. */
  handles?: CurveHandles;
  /** Fixed shapes that handles cannot describe. */
  shape?: (u: number) => number;
  /** Starting handles when a fixed shape is opened for reshaping. */
  seed?: CurveHandles;
}

/** A preset or a drawn curve, as the curve editor and previews show it. */
export interface Curve {
  id: KeyframeEase;
  name: string;
  handles?: CurveHandles;
  shape?: (u: number) => number;
  seed?: CurveHandles;
}

function bounceOut(u: number) {
  const n = 7.5625;
  const d = 2.75;
  if (u < 1 / d) return n * u * u;
  if (u < 2 / d) return n * (u - 1.5 / d) ** 2 + 0.75;
  if (u < 2.5 / d) return n * (u - 2.25 / d) ** 2 + 0.9375;
  return n * (u - 2.625 / d) ** 2 + 0.984375;
}

function springOut(u: number) {
  if (u <= 0 || u >= 1) return u;
  return 2 ** (-10 * u) * Math.sin((u * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
}

export const curvePresets: CurvePreset[] = [
  { id: '', name: 'Linear', group: 'Basic', handles: [0, 0, 1, 1] },
  { id: 'easeIn', name: 'Ease in', group: 'Basic', handles: [0.42, 0, 1, 1] },
  { id: 'easeOut', name: 'Ease out', group: 'Basic', handles: [0, 0, 0.58, 1] },
  {
    id: 'ease',
    name: 'Ease in and out',
    group: 'Basic',
    shape: (u) => u * u * (3 - 2 * u),
    seed: [0.45, 0, 0.55, 1],
  },
  { id: 'hold', name: 'Hold', group: 'Basic', shape: () => 0 },
  { id: 'sineIn', name: 'Gentle in', group: 'Smooth', handles: [0.12, 0, 0.39, 0] },
  { id: 'sineOut', name: 'Gentle out', group: 'Smooth', handles: [0.61, 1, 0.88, 1] },
  { id: 'sineInOut', name: 'Gentle in and out', group: 'Smooth', handles: [0.37, 0, 0.63, 1] },
  { id: 'glide', name: 'Glide', group: 'Smooth', handles: [0.83, 0, 0.17, 1] },
  { id: 'expoIn', name: 'Rush in', group: 'Strong', handles: [0.7, 0, 0.84, 0] },
  { id: 'expoOut', name: 'Rush out', group: 'Strong', handles: [0.16, 1, 0.3, 1] },
  { id: 'expoInOut', name: 'Snap', group: 'Strong', handles: [0.87, 0, 0.13, 1] },
  { id: 'brake', name: 'Brake', group: 'Strong', handles: [0, 0.55, 0.45, 1] },
  { id: 'backIn', name: 'Wind up', group: 'Overshoot', handles: [0.36, 0, 0.66, -0.56] },
  { id: 'backOut', name: 'Overshoot', group: 'Overshoot', handles: [0.34, 1.56, 0.64, 1] },
  {
    id: 'backInOut',
    name: 'Wind up and overshoot',
    group: 'Overshoot',
    handles: [0.68, -0.6, 0.32, 1.6],
  },
  { id: 'bounceOut', name: 'Bounce', group: 'Bouncy', shape: bounceOut },
  { id: 'bounceIn', name: 'Bounce in', group: 'Bouncy', shape: (u) => 1 - bounceOut(1 - u) },
  { id: 'elasticOut', name: 'Spring', group: 'Bouncy', shape: springOut },
  { id: 'elasticIn', name: 'Spring in', group: 'Bouncy', shape: (u) => 1 - springOut(1 - u) },
];

export const curveGroups: CurveGroup[] = ['Basic', 'Smooth', 'Strong', 'Overshoot', 'Bouncy'];

const presetById = new Map(curvePresets.map((preset) => [preset.id, preset]));

/** `cubic-bezier` from (0,0) to (1,1), solved for x by bisection (x is monotonic). */
export function cubicBezier([x1, y1, x2, y2]: CurveHandles, u: number) {
  const [cx, cy] = [3 * x1, 3 * y1];
  const [bx, by] = [3 * (x2 - x1) - cx, 3 * (y2 - y1) - cy];
  const [ax, ay] = [1 - cx - bx, 1 - cy - by];
  let [lo, hi, t] = [0, 1, u];
  for (let n = 0; n < 40; n++) {
    const x = ((ax * t + bx) * t + cx) * t;
    if (Math.abs(x - u) < 1e-6) break;
    if (x < u) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return ((ay * t + by) * t + cy) * t;
}

/** The curve a key uses toward the next key. Unknown names fall back to linear. */
export function curveOf(key: Pick<Keyframe, 'ease' | 'curve'>): Curve {
  if (key.ease === 'custom' && key.curve)
    return { id: 'custom', name: 'Custom curve', handles: key.curve };
  return presetById.get(key.ease ?? '') ?? curvePresets[0];
}

/** Progress along `curve` at `u` (0..1); may leave 0..1 for curves that overshoot. */
export function shapeAt(curve: Curve, u: number) {
  const t = Math.max(0, Math.min(1, u));
  if (curve.shape) return curve.shape(t);
  return curve.handles ? cubicBezier(curve.handles, t) : t;
}

export const progress = (key: Pick<Keyframe, 'ease' | 'curve'>, u: number) =>
  shapeAt(curveOf(key), u);

export const sameHandles = (a?: CurveHandles, b?: CurveHandles) =>
  !!a && !!b && a.every((value, n) => Math.abs(value - b[n]) < 1e-3);

/** Handles x stay in 0..1 so time only moves forward; y may overshoot within -2..3. */
export function clampHandles([x1, y1, x2, y2]: CurveHandles): CurveHandles {
  const x = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  const y = (v: number) => Math.round(Math.max(-2, Math.min(3, v)) * 100) / 100;
  return [x(x1), y(y1), x(x2), y(y2)];
}

/** The `ease`/`curve` fields for drawn handles, using a preset's name when they match one. */
export function curveFields(handles: CurveHandles): Pick<Keyframe, 'ease' | 'curve'> {
  const preset = curvePresets.find((p) => sameHandles(p.handles, handles));
  return preset ? { ease: preset.id } : { ease: 'custom', curve: clampHandles(handles) };
}

/** Handles describing the same timing played backwards (ease in becomes ease out). */
export const mirroredHandles = ([x1, y1, x2, y2]: CurveHandles): CurveHandles => [
  1 - x2,
  1 - y2,
  1 - x1,
  1 - y1,
];

/** SVG path of a curve drawn into a `width`×`height` box with `pad` around the 0..1 square. */
export function curvePath(curve: Curve, width: number, height: number, pad: number, steps = 40) {
  const points: string[] = [];
  for (let n = 0; n <= steps; n++) {
    const u = n / steps;
    const x = pad + u * (width - 2 * pad);
    const y = height - pad - shapeAt(curve, u) * (height - 2 * pad);
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `M${points.join('L')}`;
}
