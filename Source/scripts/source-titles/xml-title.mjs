// Parses an XML title design (nested TimeLine elements with property bags) into the neutral
// design model shared with the JSON parser.
import { xmlText } from './xml-text.mjs';
import { child, children, parseXml } from './xml-tree.mjs';
import { finite, pair } from './units.mjs';

const CLASS = {
  group: '{8F6EF468-2F80-A782-B74B-DB21422F6BC5}',
  media: '{FC850F8E-F304-4E87-A00C-9A43291D317F}',
  caption: '{4E03287E-3F81-43F0-9548-9E42627C9FC1}',
  captionV2: '{9FA01DBA-A986-42BD-B998-C32FB407AD8B}',
  vector: '{79611D62-6E52-4062-B6F5-15B06C6D3881}',
};
const FADE = '0CAA397E-6EB2-4E51-9DF7-B7DDB338EB22';
const TEMPLATE_PATH = /^%TemplatePath%[\\/]/i;

/** Direct properties of a TimeLine element as key -> value. */
function properties(timeline) {
  const bag = {};
  for (const property of children(child(timeline, 'Properties'), 'Property'))
    bag[property.attributes.key] = property.attributes.value;
  return bag;
}

function frameRate(props, fallback) {
  const [num, den] = pair(props['Render.Framerate']) ?? [];
  return num && den ? num / den : fallback;
}

function range(props, fps) {
  const [first, last] = pair(props['Render.RangeFrameNumber'] ?? props['Render.ContentRange']) ?? [
    0, 0,
  ];
  return { start: first / fps, end: (last + 1) / fps };
}

function placement(props) {
  const [x, y] = pair(props['Transform.CenterPoint']) ?? [0.5, 0.5];
  const [scaleX, scaleY] = pair(props['Transform.ResizeScale']) ?? [1, 1];
  return { x, y, scaleX, scaleY, rotation: finite(props['Transform.Angle']), curves: {} };
}

/**
 * Inline caption animation settings. Configurations that only ramp opacity (Property 0) are
 * the built-in fade; any other animated property is reported as unsupported.
 */
export function inlineAnimation(config, { type, inRatio, outRatio, duration }) {
  const properties = [...config.matchAll(/<AnimationConfig\b[^>]*\bProperty="(\d+)"/g)].map(
    (m) => m[1],
  );
  const fade = properties.length > 0 && properties.every((property) => property === '0');
  return {
    type,
    id: '',
    name: fade ? 'fade' : 'caption motion',
    fade,
    duration: 0,
    inDuration: inRatio * duration,
    outDuration: outRatio * duration,
  };
}

function animation(props, duration) {
  const type = finite(props['Animation.Type']);
  const id = String(props['Animation.StringParam'] ?? '');
  const name =
    props['Animation.Name'] ||
    id
      .split(/[\\/]/)
      .pop()
      .replace(/\.xml$/i, '');
  const inRatio = finite(props['Animation.InRatio']);
  const outRatio = finite(props['Animation.OutRatio']);
  if (!type || (!id && !name && !inRatio && !outRatio)) return undefined;
  if (id.trimStart().startsWith('<'))
    return inlineAnimation(id, { type, inRatio, outRatio, duration });
  return {
    type,
    id: TEMPLATE_PATH.test(id) || id.includes('/') ? name : id,
    name: name || id,
    // A preset-less type 3 animation is the built-in caption fade.
    fade: id.toUpperCase() === FADE || (type === 3 && !id),
    duration: 0,
    inDuration: inRatio * duration,
    outDuration: outRatio * duration,
  };
}

function templateFile(value) {
  return value && TEMPLATE_PATH.test(value) ? value.replace(TEMPLATE_PATH, '') : undefined;
}

function mediaSource(props) {
  const files = [props['kAlphaVideo_FullHDDataFilepath'], props['Absolute.FilePath']]
    .map(templateFile)
    .filter(Boolean);
  const unique = [...new Set(files)];
  // Which of the two files is the matte is measured later; both are listed here.
  return {
    candidates: unique,
    sourceIn: 0,
    external: !unique.length && Boolean(props['Absolute.FilePath']),
  };
}

/** Keyframe segments with actual nodes; empty segments store `"nodes":null`. */
const keyframed = (props) =>
  Object.entries(props).some(([key, value]) => /keyframe/i.test(key) && /"nodes":\[\{/.test(value));

function layerOf(timeline, context) {
  const props = properties(timeline);
  const fps = frameRate(props, context.fps);
  const { start, end } = range(props, fps);
  const opacity =
    props['Composition.Opacity'] === undefined
      ? 1
      : finite(props['Composition.Opacity'], 255) / 255;
  const base = {
    track: context.index,
    start,
    end,
    ...placement(props),
    opacity: { value: opacity, curve: [], blend: finite(props['Composition.Mode']) },
    effects: [],
    issues: keyframed(props) ? ['keyframes'] : [],
    animations: { loop: animation(props, end - start) },
  };
  const kind = props.REFCLSID;
  if (kind === CLASS.media) return { ...base, kind: 'media', media: mediaSource(props) };
  if (kind === CLASS.caption || kind === CLASS.captionV2)
    return { ...base, kind: 'text', text: xmlText(props['Text.Section.CaptionData'] ?? '') };
  if (kind === CLASS.vector)
    return { ...base, kind: 'unsupported', reason: 'vector animation layer' };
  if (kind === CLASS.group) return { ...base, kind: 'unsupported', reason: 'nested group' };
  return { ...base, kind: 'unsupported', reason: `layer class ${kind ?? 'unknown'}` };
}

/** Parses data.xml text into {format, canvas, duration, layers}; throws on unreadable data. */
export function parseXmlTitle(text, { width = 1920, height = 1080 } = {}) {
  const top = child(parseXml(text), 'TimeLine');
  if (!top) throw Error('Design has no timeline');
  const props = properties(top);
  const fps = frameRate(props, 25);
  const { end } = range(props, fps);
  const layers = children(top, 'TimeLine').map((timeline, index) =>
    layerOf(timeline, { fps, index }),
  );
  if (keyframed(props)) layers.forEach((layer) => layer.issues.push('keyframed group'));
  return {
    format: 'xml',
    canvas: { width, height, fps },
    duration: end || Math.max(0, ...layers.map((layer) => layer.end)),
    outer: { ...placement(props), effects: [] },
    layers,
  };
}
