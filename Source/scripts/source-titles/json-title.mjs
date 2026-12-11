// Parses a JSON title design (a TlbTitleClip with a nested timeline) into the neutral design
// model shared with the XML parser. Values stay in stored units; nothing is resolved on disk.
import { jsonText } from './json-text.mjs';
import { keyframeSets } from './keyframes.mjs';
import { inlineAnimation } from './xml-title.mjs';
import { finite, parseJson, seconds } from './units.mjs';

const TRANSFORM = 'video/effect/transform';
const CROP = 'video/effect/crop-pan-zoom';
const CLIP = { media: 1, text: 4, effect: 8 };
const FADE = '0CAA397E-6EB2-4E51-9DF7-B7DDB338EB22';
const channels = {
  Position_x: 'x',
  Position_y: 'y',
  Scale_x: 'scaleX',
  Scale_y: 'scaleY',
  Rotation: 'rotation',
};

function numericParams(effect) {
  const params = {};
  for (const param of effect.paramList ?? []) {
    const value = param.fxParam?.unValue;
    if (typeof value === 'number' && Number.isFinite(value) && param.name)
      params[param.name] = value;
  }
  return params;
}

function curves(effect) {
  const result = {};
  for (const entry of effect.paramMapList ?? []) {
    const sets = keyframeSets(entry.keyFrame);
    if (sets.length && entry.name) result[entry.name] = sets;
  }
  return result;
}

function enabledEffects(clip) {
  return (clip.effectChainList ?? [])
    .filter((chain) => chain.enable !== false)
    .flatMap((chain) => chain.effectList ?? [])
    .filter((effect) => effect.enable !== false && effect.id);
}

function placement(effects) {
  const transform = effects.find((effect) => effect.id === TRANSFORM);
  const params = transform ? numericParams(transform) : {};
  const keyed = transform ? curves(transform) : {};
  const result = {
    x: finite(params.Position_x, 0.5),
    y: finite(params.Position_y, 0.5),
    scaleX: finite(params.Scale_x, 100) / 100,
    scaleY: finite(params.Scale_y, 100) / 100,
    rotation: finite(params.Rotation),
    curves: {},
  };
  for (const [name, channel] of Object.entries(channels))
    if (keyed[name]) result.curves[channel] = keyed[name];
  return result;
}

function cropIssue(effects) {
  const crop = effects.find((effect) => effect.id === CROP);
  const p = crop ? numericParams(crop) : {};
  const cropped = finite(p.crop_x) || finite(p.crop_y) || finite(p.crop_width, 1) !== 1;
  return cropped || finite(p.crop_height, 1) !== 1 ? ['crop'] : [];
}

function otherEffects(effects) {
  return effects
    .filter((effect) => effect.id !== TRANSFORM && effect.id !== CROP)
    .map((effect) => ({
      id: effect.id,
      name: effect.display || effect.id,
      params: numericParams(effect),
    }));
}

function animation(value, duration, { loop = false } = {}) {
  if (!value || !Number(value.type)) return undefined;
  const id = String(value.stringParam ?? '');
  const [inRatio, outRatio] = [finite(value.inRatio), finite(value.outRatio)];
  // Clip-level animations only play when given a share of the clip.
  if (loop && !inRatio && !outRatio) return undefined;
  if (!id && !value.name && !value.charXml) return undefined;
  const ticks = finite(value.duration);
  const timing = { type: Number(value.type), inRatio, outRatio, duration };
  if (value.type === 3 && value.charXml)
    return { ...inlineAnimation(value.charXml, timing), duration: seconds(ticks) };
  return {
    type: Number(value.type),
    id: id || String(value.name),
    name: String(value.name || id),
    fade: id.toUpperCase() === FADE,
    duration: seconds(ticks),
    inDuration: inRatio * duration,
    outDuration: outRatio * duration,
  };
}

function opacity(clip) {
  const pip = parseJson(clip.pipBuf) ?? {};
  return {
    value: finite(pip.Opacity, 100) / 100,
    curve: keyframeSets(pip.OpacityKeyFrame),
    blend: finite(pip.BlendMode),
  };
}

function mediaSource(clip) {
  const speed = keyframeSets(clip.speed?.speedParam);
  return {
    file: clip.filename,
    alpha: clip.alphaFilename || undefined,
    sourceIn: seconds(clip.inPoint),
    sequence: Boolean(clip.picSequence),
    speedChange: speed.some((set) => finite(set._value, 1) !== 1),
  };
}

function layer(clip, track) {
  const effects = enabledEffects(clip);
  const start = seconds(clip.tlBegin);
  const end = seconds(clip.tlEnd);
  const base = {
    track,
    start,
    end,
    ...placement(effects),
    opacity: opacity(clip),
    effects: otherEffects(effects),
    issues: cropIssue(effects),
    animations: {
      in: animation(clip.inAnimation, end - start),
      out: animation(clip.outAnimation, end - start),
      loop: animation(clip.animation, end - start, { loop: true }),
    },
  };
  if (clip.type === CLIP.text) return { ...base, kind: 'text', text: jsonText(clip.scriptBuf) };
  if (clip.type === CLIP.media) return { ...base, kind: 'media', media: mediaSource(clip) };
  if (clip.type === CLIP.effect) return { ...base, kind: 'effect' };
  return { ...base, kind: 'unsupported', reason: `layer type ${clip.type}` };
}

/** Parses data.json text into {format, canvas, duration, layers}; throws on unreadable data. */
export function parseJsonTitle(text) {
  const root = parseJson(String(text).replace(/^ï»¿/, ''));
  const timeline = root?.subTimeline?.timelineInfos?.[0];
  if (!timeline) throw Error('Design has no nested timeline');
  const rate = timeline.frameRate ?? {};
  const layers = (timeline.trackInfos ?? []).flatMap((track, index) =>
    track.visible === false
      ? []
      : (track.clipList ?? [])
          .filter((clip) => clip.enable !== false)
          .map((clip) => layer(clip, index)),
  );
  const outer = enabledEffects(root);
  return {
    format: 'json',
    canvas: {
      width: finite(timeline.resolutionWidth, 1920),
      height: finite(timeline.resolutionHeight, 1080),
      fps: finite(rate.num, 25) / finite(rate.den, 1) || 25,
    },
    duration:
      seconds(finite(root.tlEnd) - finite(root.tlBegin)) ||
      Math.max(0, ...layers.map((l) => l.end)),
    outer: { ...placement(outer), effects: otherEffects(outer) },
    layers,
  };
}
