// Text animation presets become single-line title designs: a centered editable line that
// plays the preset. Animated presets use the renderer's text animators; motion presets
// become transform keyframes. Anything else stays unavailable rather than playing statically.
import { keyframeSets } from './keyframes.mjs';
import { supportedAnimation } from './layer-common.mjs';
import { parseJson, seconds } from './units.mjs';

const MOTION = 'video/effect/motion';
const ANIMATION_SECONDS = 1;
const DESIGN_SECONDS = 3;
const BOX = 0.5;
const channels = {
  Position_x: 'x',
  Position_y: 'y',
  Scale_x: 'scaleX',
  Scale_y: 'scaleY',
  Rotation: 'rotation',
};

function textBlock() {
  return {
    runs: [
      {
        text: 'Your Text',
        font: 'Segoe UI Bold',
        size: 100,
        bold: true,
        italic: false,
        color: 0xffffff,
        alpha: 1,
      },
    ],
    align: 'center',
    charSpace: 0,
    lineSpace: 0,
    issues: [],
  };
}

function baseLayer(duration) {
  return {
    kind: 'text',
    track: 0,
    start: 0,
    end: duration,
    x: 0.5,
    y: 0.5,
    scaleX: BOX,
    scaleY: 0.2,
    rotation: 0,
    curves: {},
    opacity: { value: 1, curve: [], blend: 0 },
    effects: [],
    issues: [],
    animations: {},
    text: textBlock(),
  };
}

/** Motion keyframes; scale curves are stored in percent of the line's natural size. */
function motionCurves(effect, layer) {
  for (const entry of effect.paramMapList ?? []) {
    const sets = keyframeSets(entry.keyFrame);
    if (entry.name === 'Opacity') layer.opacity.curve = sets;
    const channel = channels[entry.name];
    if (!channel) continue;
    const factor = channel.startsWith('scale') ? BOX : 1;
    layer.curves[channel] = sets.map((set) => ({ ...set, _value: Number(set._value) * factor }));
  }
}

function animatorLayer(animation, id, outgoing) {
  const layer = baseLayer(DESIGN_SECONDS);
  const value = {
    type: 5,
    id,
    name: animation.name || id,
    duration: ANIMATION_SECONDS,
  };
  layer.animations[outgoing ? 'out' : 'in'] = value;
  return layer;
}

/**
 * The renderer id a preset's animation is stored under: the preset code for per-character
 * (type 5) and transition (types 2 and 4) presets, the name for built-in caption ones (type 3).
 */
function presetAnimationId(animation) {
  if (!animation) return undefined;
  if ([2, 4, 5].includes(animation.type)) return animation.stringParam;
  return animation.type === 3 ? animation.name : undefined;
}

/**
 * Neutral design for a text animation preset's data.json, or {reason} when the preset is
 * neither a per-character animator nor a plain motion.
 */
export function textAnimationDesign(text, folderName) {
  const data = parseJson(String(text).replace(/^﻿/, ''));
  if (!data) return { reason: 'unreadable preset' };
  const canvas = { width: 1920, height: 1080, fps: 25 };
  const outgoing = /_out_/i.test(folderName);
  // The preset is its animation: without a renderer animator it would only be static text.
  const animatorId = presetAnimationId(data.animation);
  if (supportedAnimation(animatorId)) {
    const layer = animatorLayer(data.animation, animatorId, outgoing);
    return { design: { format: 'animation', canvas, duration: DESIGN_SECONDS, layers: [layer] } };
  }
  const effects = data.effectChain?.effectList ?? [];
  if (effects.length === 1 && effects[0].id === MOTION) {
    const duration = seconds(data.outPoint) || DESIGN_SECONDS;
    const layer = baseLayer(duration);
    motionCurves(effects[0], layer);
    return { design: { format: 'animation', canvas, duration, layers: [layer] } };
  }
  const name = data.animation?.name || data.effectChain?.name || effects[0]?.display || 'preset';
  return { reason: `animation ${name}` };
}
