// Text styling from a JSON design's scriptBuf, in the design's own text-image pixels.
import { finite, parseJson } from './units.mjs';

const enabled = (value) => Boolean(value && (value.Enable || value.enable));
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function gradient(value) {
  if (!enabled(value) || !Array.isArray(value.ColorPos) || value.ColorPos.length < 2)
    return undefined;
  return {
    angle: finite(value.Angle),
    stops: value.ColorPos.map((stop) => ({ offset: finite(stop.Pos) / 100, color: stop.Color })),
  };
}

function border(value) {
  if (!enabled(value) || !(finite(value.Size) > 0)) return undefined;
  return {
    size: finite(value.Size),
    color: value.Color,
    alpha: finite(value.Alpha, 255) / 255,
    blur: finite(value.BlurRadius),
    gradient: gradient(value.Gradient),
  };
}

/** Face texture image: FillMode 0 stretches it over the text, 1 tiles it; 2 (an image loop) is not drawn. */
function texture(value) {
  if (!enabled(value) || ![0, 1].includes(value.FillMode) || !value.File) return undefined;
  return { file: String(value.File), fill: value.FillMode === 1 ? 'tile' : 'stretch' };
}

function shadow(value) {
  if (!enabled(value)) return undefined;
  return {
    color: value.Color,
    alpha: finite(value.Alpha, 255) / 255,
    blur: finite(value.BlurRadius),
    distance: finite(value.Distance),
    direction: finite(value.Direction, 3),
  };
}

/** Features a run uses that the title renderer cannot draw. */
function runIssues(run) {
  const issues = [];
  const basic = run.Basic ?? {};
  if (basic.Effect) issues.push(`text effect ${basic.Effect}`);
  const faceLoop = enabled(basic.Texture) && !texture(basic.Texture);
  if (faceLoop || enabled(run.Border?.Texture) || enabled(run.Shadow?.Texture))
    issues.push('texture');
  if (enabled(basic.BgTexture)) issues.push('background texture');
  if (run.Underline) issues.push('underline');
  if ((basic.TextColor?.length ?? 0) > 1) issues.push('multi-color fill');
  return issues;
}

function run(data, fill) {
  const basic = data.Basic ?? {};
  const outline = border(data.Border);
  // A disabled face with a border is hollow text: the run stays visible without its face.
  const hollow = basic.Enable === 0 && Boolean(outline);
  const visible = basic.Enable !== 0 || hollow;
  return {
    hollow,
    text: String(data.CharData ?? ''),
    font: basic.FontName,
    size: finite(basic.FontSize, 72),
    bold: Boolean(basic.FontBold),
    italic: Boolean(basic.FontItalic),
    color: basic.TextColor?.[0]?.Color ?? 0xffffff,
    alpha: visible ? finite(basic.TextAlpha, 255) / 255 : 0,
    blur: finite(basic.TextBlurRadius),
    // Newer designs keep the face texture on the run instead of the whole text.
    texture: texture(basic.Texture),
    gradient: fill,
    border: outline,
    shadow: shadow(data.Shadow),
  };
}

function background(value) {
  if (!enabled(value)) return undefined;
  return {
    color: value.Color,
    alpha: finite(value.Alpha, 255) / 255,
    padding: ['Left', 'Top', 'Right', 'Bottom'].map((side) => finite(value[side])),
    roundness: finite(value.Radian) / 100,
  };
}

function glow(value) {
  if (!enabled(value)) return undefined;
  return {
    color: value.color,
    intensity: finite(value.intensity) / 100,
    range: finite(value.range),
  };
}

/**
 * Extra text layers (ExternAttr): copies of the text drawn behind it, each with its own face,
 * border and shadow, moved by a stored-pixel offset. The copies keep the main runs' text and
 * font; entries that would draw nothing are dropped.
 */
function extraLayers(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!isObject(entry)) return [];
    const paint = run({ ...entry, CharData: '' }, gradient(entry.Basic?.Gradient));
    if (!(paint.alpha > 0) && !paint.border && !paint.shadow) return [];
    const { text, font, size, bold, italic, ...style } = paint;
    const offset = { x: finite(entry.Offset?.x), y: finite(entry.Offset?.y) };
    return [{ offset, style, issues: runIssues(entry) }];
  });
}

function layoutIssues(script) {
  const issues = [];
  if (enabled(script.Texture) && !texture(script.Texture)) issues.push('texture');
  if (enabled(script.Curve)) issues.push('curved text path');
  const rotate = script.Rotate3D ?? {};
  if (finite(rotate.x) || finite(rotate.y) || finite(rotate.z)) issues.push('3D text rotation');
  if (finite(script.Layout?.Angle)) issues.push('text angle');
  if (script.Layout?.TextAlignMode === 'vertical') issues.push('vertical text');
  if (/"path":"[^"]/.test(JSON.stringify(script.ImageLayer ?? {}))) issues.push('image in text');
  return issues;
}

/** Parsed text block, or undefined when scriptBuf is unreadable or empty. */
export function jsonText(scriptBuf) {
  const script = parseJson(scriptBuf);
  if (!script || !Array.isArray(script.TextData) || !script.TextData.length) return undefined;
  const fill = gradient(script.Gradient);
  const runs = script.TextData.map((data) => run(data, fill)).map((item) => ({
    ...item,
    text: item.text.replace(/\r\n?/g, '\n'),
  }));
  if (!runs.some((item) => item.text.trim())) return undefined;
  const layout = script.Layout ?? {};
  const extras = extraLayers(script.ExternAttr);
  return {
    runs,
    align: ['left', 'center', 'right'].includes(layout.TextAlign) ? layout.TextAlign : 'center',
    // Spacing is stored in percent of the font size (Layout repeats the first run's value).
    charSpace: (finite(layout.CharSpace) / 100) * runs[0].size,
    lineSpace: (finite(layout.LineSpace) / 100) * runs[0].size,
    background: background(script.Background),
    glow: glow(script.Glow),
    texture: texture(script.Texture),
    extras,
    issues: [
      ...new Set([
        ...layoutIssues(script),
        ...script.TextData.flatMap(runIssues),
        ...extras.flatMap((extra) => extra.issues),
      ]),
    ],
  };
}
