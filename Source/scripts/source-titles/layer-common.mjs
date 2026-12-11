// Timing, placement, keyframes, effects and animations shared by every converted layer.
import { convertKeyframes } from './keyframes.mjs';
import { clamp, round } from './units.mjs';

/**
 * Text animations the title renderer implements: per-character animators (animators.rs) and
 * whole-text animators (blocks.rs). Keep in sync with both. Ids compare without case.
 */
const ANIMATION_IDS = [
  // Per-character animators.
  'MG_2d_09',
  'MG_2d_41',
  'MG_2d_40',
  'MG_2d_05',
  'MG_2d_01',
  'MG_2d_02',
  'MG_2d_32',
  'MG_2d_20',
  'MG_2d_08',
  'MG_2d_21',
  'MG_2d_06',
  'MG_2d_04',
  'MG_2d_22',
  'MG_2d_25',
  'MG_2d_33',
  'MG_2d_23',
  'MG_2d_42',
  'MG_2d_10',
  'MG_2d_13',
  'MG_2d_15',
  'MG_2d_16',
  'MG_2d_43',
  'MG_2d_07',
  'Char_Cursor_02',
  'Type Writer',
  'Random 2',
  'MG_2d_11',
  'MG_2d_12',
  'MG_2d_34',
  'Cinema style',
  'Ease Shift Up',
  'Literal Shift Up',
  'RichTick',
  'Raise Up',
  'Drop Down',
  'TypeWriteBounce',
  'Wavy style',
  'Random',
  'Doomo Design',
  'Quick Single Blur',
  'String Blur',
  'B817DCA8-C55C-4417-AD6D-95FE79D3DC55',
  '651758B8-2E50-49EA-ADB1-9B2DB30C7908',
  '58C94965-4442-4E22-8E69-380C4D1884B9',
  // Whole-text animators: Left/Right/Up/Down Dir Insert, Erase, LinearWipe, Push, Round zoom out.
  '0A6EE4AB-01BC-4D82-AA52-03FFA6F708DC',
  '13C68E5A-746D-4645-8A84-52CBBB7F113B',
  'C6163B42-A2C4-45E2-8D5F-347A0CCC2631',
  '8C3B822D-8C59-4A7B-AF96-56E280CFB7C0',
  '667A322D-7351-44fd-AACC-17B0F766DA5F',
  'FD4A4891-4E1C-4e05-B290-8195CC55E8C5',
  '925C36FB-9EE1-4fca-899F-549D8328F2DC',
  '97D5B991-903E-43bc-9B03-A808F74692D3',
];
const SUPPORTED = new Set(ANIMATION_IDS.map((id) => id.toLowerCase()));

/** Whether the title renderer draws the animation stored under `id`. */
export function supportedAnimation(id) {
  return typeof id === 'string' && SUPPORTED.has(id.toLowerCase());
}
const MAX_EFFECTS = 16;
const MAX_PARAMS = 64;
const shortId = (value) => {
  const text = String(value ?? '').trim();
  return text && text.length <= 64 && !/[\u0000-\u001f]/.test(text) ? text : undefined;
};

function channelKeys(layer, { start, end, scale }) {
  const options = { offset: start, end };
  const curves = layer.curves ?? {};
  const relative = (base) => (value) => value / 100 / (base || 1);
  return {
    x: convertKeyframes(curves.x ?? [], options),
    y: convertKeyframes(curves.y ?? [], options),
    scaleX: convertKeyframes(curves.scaleX ?? [], { ...options, ...scaled(relative(scale.x)) }),
    scaleY: convertKeyframes(curves.scaleY ?? [], { ...options, ...scaled(relative(scale.y)) }),
    rotation: convertKeyframes(curves.rotation ?? [], options),
    opacity: convertKeyframes(layer.opacity.curve, {
      ...options,
      ...scaled((v) => clamp(v / 100, 0, 1)),
    }),
  };
}
const scaled = (map) => ({ map, slope: map(1) - map(0) });

function fadeKeys(layer, { start, end, opacity }) {
  // In and out animations store their own length; clip-level ones store shares of the clip.
  const { in: entering, out: leaving, loop } = layer.animations ?? {};
  const length = (animation, share) => (animation?.fade ? animation.duration || share : 0);
  const fadeIn = Math.max(length(entering, entering?.inDuration), loop?.fade ? loop.inDuration : 0);
  const fadeOut = Math.max(
    length(leaving, leaving?.outDuration),
    loop?.fade ? loop.outDuration : 0,
  );
  if (!fadeIn && !fadeOut) return [];
  const inEnd = Math.min(start + fadeIn, (start + end) / 2);
  const outStart = Math.max(end - fadeOut, inEnd);
  const points = [
    [start, fadeIn ? 0 : opacity],
    [inEnd, opacity],
    [outStart, opacity],
    [end, fadeOut ? 0 : opacity],
  ];
  const keys = [];
  for (const [time, value] of points) {
    const key = { time: round(time, 5), value: round(value, 4), interpolation: 'linear' };
    if (!keys.length || key.time > keys.at(-1).time) keys.push(key);
  }
  return keys;
}

/** Template keyframes with empty channels removed. */
export function layerKeyframes(layer, timing) {
  const keys = channelKeys(layer, timing);
  if (!keys.opacity.length) keys.opacity = fadeKeys(layer, timing);
  return Object.fromEntries(Object.entries(keys).filter(([, list]) => list.length >= 2));
}

/** Non-placement effects as template effects (renderer reports them as ignored). */
export function layerEffects(layer, issues) {
  const effects = [];
  for (const effect of layer.effects ?? []) {
    const kind = shortId(effect.id);
    if (!kind || effects.length >= MAX_EFFECTS) {
      issues.add(`effect ${effect.name}`);
      continue;
    }
    const params = Object.entries(effect.params ?? {})
      .filter(([name, value]) => name.length <= 64 && Number.isFinite(value))
      .slice(0, MAX_PARAMS);
    effects.push({ kind, params: Object.fromEntries(params) });
  }
  return effects;
}

function textAnimation(animation, duration = animation.duration) {
  const id = shortId(animation.type === 5 ? animation.id : animation.id || animation.name);
  return id ? { id, duration: round(clamp(duration, 0, 600), 4) } : undefined;
}

/**
 * A clip-level animation plays its intro over the clip's first share and its outro over the
 * last share. Supported ones fill the in and out slots the layer leaves free.
 */
function clipAnimation(loop, result, unsupported) {
  const id = textAnimation(loop)?.id;
  if (!supportedAnimation(id)) {
    unsupported.add(loop.name);
    return;
  }
  if (!result.inAnim && loop.inDuration > 0) result.inAnim = textAnimation(loop, loop.inDuration);
  if (!result.outAnim && loop.outDuration > 0)
    result.outAnim = textAnimation(loop, loop.outDuration);
}

/**
 * Text in/out animations for the template. Fades become opacity keyframes elsewhere; other
 * animations keep their identifier so the renderer reports them while drawing statically.
 */
export function textAnimations(layer, unsupported) {
  const result = {};
  for (const [slot, field] of [
    ['in', 'inAnim'],
    ['out', 'outAnim'],
  ]) {
    const animation = layer.animations?.[slot];
    if (!animation || animation.fade) continue;
    const converted = textAnimation(animation);
    if (converted) result[field] = converted;
    if (!converted || !supportedAnimation(converted.id)) unsupported.add(animation.name);
  }
  const loop = layer.animations?.loop;
  if (loop && !loop.fade) clipAnimation(loop, result, unsupported);
  return result;
}

/** Animations on non-text layers cannot be represented; they are reported. */
export function otherAnimations(layer, unsupported) {
  for (const animation of Object.values(layer.animations ?? {}))
    if (animation && !animation.fade) unsupported.add(animation.name);
}
