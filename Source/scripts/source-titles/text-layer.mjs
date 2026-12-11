// Converts a parsed text block into template text runs sized to the stored layout box.
//
// Stored designs size text by its box: the box's canvas-relative width matches the drawn
// text width (plus any background padding). Font sizes are therefore measured from the
// actual font advances and scaled so the widest line spans the box.
import { lineWidthEm, resolveFont } from './fonts.mjs';
import { clamp, rgbColor, round, shadowOffset } from './units.mjs';

const LINE_PITCH = 1.2;
/** Approximate height of one line's glyphs (capitals plus descenders), in em. */
const INK_HEIGHT = 0.9;
/** Text taller than its box by more than this is shrunk to fit (guards bad measurements). */
const HEIGHT_TOLERANCE = 1.15;

function fontFor(run, context) {
  const resolved = resolveFont(
    run.font,
    context.packFonts,
    context.systemFonts,
    context.sharedFonts,
  );
  if (!resolved) context.issues.add(`font unavailable: ${run.font || 'unnamed'}`);
  else if (resolved.bundled) context.bundled.set(resolved.font.file, resolved.font);
  return resolved?.font;
}

/** Lines of {run, text} segments, splitting runs at line breaks. */
function lines(runs) {
  const result = [[]];
  runs.forEach((run, index) =>
    run.text.split('\n').forEach((part, n) => {
      if (n > 0) result.push([]);
      if (part) result.at(-1).push({ index, text: part });
    }),
  );
  return result;
}

function naturalSize(text, fonts) {
  const spacing = text.charSpace;
  const rows = lines(text.runs);
  const widths = rows.map((row) =>
    row.reduce((sum, { index, text: part }) => {
      const run = text.runs[index];
      return sum + lineWidthEm(fonts[index], part) * run.size + spacing * [...part].length;
    }, 0),
  );
  const tallest = Math.max(...text.runs.map((run) => run.size));
  const gaps = Math.max(0, rows.length - 1);
  return {
    width: Math.max(0, ...widths) - spacing,
    // Visible height: line pitches between lines plus roughly one line of ink.
    height: gaps * (tallest * LINE_PITCH + text.lineSpace) + tallest * INK_HEIGHT,
  };
}

/** Scale from stored text pixels to template pixels. */
function fitScale(text, natural, box) {
  const [left, top, right, bottom] = text.background?.padding ?? [0, 0, 0, 0];
  const width = natural.width + left + right;
  const height = natural.height + top + bottom;
  if (!(width > 0) || !(box.width > 0)) return 1;
  const byWidth = box.width / width;
  const byHeight = (box.height * HEIGHT_TOLERANCE) / height;
  return box.height > 0 && height > 0 ? Math.min(byWidth, byHeight) : byWidth;
}

const templateGradient = (gradient) => ({
  angle: gradient.angle,
  stops: gradient.stops.slice(0, 16).map((stop) => ({
    offset: round(clamp(stop.offset, 0, 1)),
    color: rgbColor(stop.color),
  })),
});
const blurRadius = (radius, scale) => round(clamp((radius || 0) * scale, 0, 500));

function borderPaint(border, scale) {
  const blur = blurRadius(border.blur, scale);
  return {
    color: rgbColor(border.color),
    // The stored size is the whole stroke, centered on the outline; the template width
    // is the part outside the glyph.
    width: round(clamp((border.size * scale) / 2, 0, 500)),
    opacity: round(border.alpha),
    ...(blur ? { blur } : {}),
    ...(border.gradient ? { gradient: templateGradient(border.gradient) } : {}),
  };
}

function paint(run, scale) {
  const result = {};
  if (run.gradient) result.gradient = templateGradient(run.gradient);
  const blur = blurRadius(run.blur, scale);
  if (blur) result.blur = blur;
  if (run.border) result.border = borderPaint(run.border, scale);
  if (run.shadow) {
    const { dx, dy } = shadowOffset(run.shadow.direction, run.shadow.distance * scale);
    result.shadow = {
      color: rgbColor(run.shadow.color),
      opacity: round(run.shadow.alpha),
      blur: round(clamp(run.shadow.blur * scale, 0, 500)),
      dx: round(clamp(dx, -2000, 2000)),
      dy: round(clamp(dy, -2000, 2000)),
    };
  }
  return result;
}

/** Template texture from the resolved image ({image, width, height}), sized like the text. */
function textureOf(source, scale, context) {
  if (!source) return undefined;
  const resolved = context.textures?.get(source);
  if (!resolved?.image) {
    context.issues.add(resolved?.error ?? 'texture image unavailable');
    return undefined;
  }
  const size = (pixels) => clamp(Math.round(pixels * scale), 1, 16384);
  return {
    image: resolved.image,
    fill: source.fill,
    width: size(resolved.width),
    height: size(resolved.height),
  };
}

function templateRun(run, font, { scale, glow, texture }) {
  const weight = Math.max(font?.weight ?? 400, run.bold ? 700 : 0);
  return {
    text: run.text,
    fontFamily: font?.family || run.font || 'Segoe UI',
    fontWeight: clamp(weight, 1, 1000),
    italic: Boolean(run.italic || font?.italic),
    fontSize: round(clamp(run.size * scale, 1, 2000), 3),
    color: rgbColor(run.color),
    opacity: round(clamp(run.alpha, 0, 1)),
    ...(run.hollow ? { fillOpacity: 0 } : {}),
    ...paint(run, scale),
    ...(texture ? { texture } : {}),
    ...(glow ? { glow } : {}),
  };
}

function glowOf(text, scale) {
  if (!text.glow) return undefined;
  return {
    color: rgbColor(text.glow.color),
    radius: round(clamp(text.glow.range * 0.1 * scale, 0, 500)),
    opacity: round(clamp(text.glow.intensity * 2, 0, 1)),
  };
}

/** Background box behind the text in template pixels, or undefined. */
function backgroundShape(text, box) {
  const background = text.background;
  if (!background) return undefined;
  const radius = (Math.min(box.width, box.height) / 2) * clamp(background.roundness, 0, 1);
  return {
    shape: 'rect',
    width: round(box.width),
    height: round(box.height),
    cornerRadius: round(radius),
    fill: rgbColor(background.color),
    fillOpacity: round(clamp(background.alpha, 0, 1)),
  };
}

const SPACES = '[ \\t\\u3000]';
const multiline = (runs) =>
  /\n/.test(
    runs
      .map((run) => run.text)
      .join('')
      .replace(/^\s*\n|\n\s*$/g, ''),
  );

/**
 * Drops blank lines before the first and after the last visible line. In multi-line text,
 * spaces at line edges are padding that would only shrink and shift the measured lines.
 */
function trimText(runs) {
  const lineEdges = multiline(runs);
  return runs.map((run, index) => {
    let text = run.text;
    if (index === 0) text = text.replace(/^\s*\n/, '');
    if (index === runs.length - 1) text = text.replace(/\n\s*$/, '');
    if (lineEdges)
      text = text
        .replace(new RegExp(`${SPACES}+\\n`, 'g'), '\n')
        .replace(new RegExp(`\\n${SPACES}+`, 'g'), '\n');
    if (lineEdges && index === 0) text = text.replace(new RegExp(`^${SPACES}+`), '');
    if (lineEdges && index === runs.length - 1) text = text.replace(new RegExp(`${SPACES}+$`), '');
    return { ...run, text };
  });
}

/**
 * Where the drawn text sits relative to the stored box center, in template pixels. The box
 * includes blank lines (and, on one line, edge spaces), but the renderer centers the
 * visible characters.
 */
function inkOffset(text, fonts, { scale, pitch }) {
  const whole = text.runs.map((run) => run.text).join('');
  const blank = (pattern) => (whole.match(pattern)?.[0].match(/\n/g) ?? []).length;
  const dy = ((blank(/^\s*\n/) - blank(/\n\s*$/)) * pitch) / 2;
  if (multiline(text.runs)) return { dx: 0, dy };
  const core = whole.replace(/^\s*\n/, '').replace(/\n\s*$/, '');
  const space = (pattern, run) => {
    const edge = core.match(new RegExp(pattern))?.[0] ?? '';
    return lineWidthEm(fonts[run], edge) * text.runs[run].size * scale;
  };
  const dx = (space(`^${SPACES}*`, 0) - space(`${SPACES}*$`, text.runs.length - 1)) / 2;
  return { dx, dy };
}

/**
 * Runs of an extra text copy: the main runs' text and font with the copy's paint, which
 * replaces the run's (including an absent gradient or texture). The copy's face alpha leaves
 * its border and shadow at full strength.
 */
function copyRuns(runs, fonts, style, { scale, context }) {
  const face = style.hollow ? 0 : round(clamp(style.alpha, 0, 1));
  return runs.map((run, index) => {
    const texture = textureOf(style.texture, scale, context);
    const { fillOpacity, ...result } = templateRun({ ...run, ...style, alpha: 1 }, fonts[index], {
      scale,
      texture,
    });
    return face < 1 ? { ...result, fillOpacity: face } : result;
  });
}

/**
 * Template text content for one layer: {runs, layout, background?, offset}.
 * `box` is the layer's {width, height} in template pixels; `context` collects fonts and issues.
 */
export function textContent(text, box, context) {
  const fonts = text.runs.map((run) => fontFor(run, context));
  const trimmed = { ...text, runs: trimText(text.runs) };
  const scale = fitScale(text, naturalSize(trimmed, fonts), box);
  const glow = glowOf(text, scale);
  const tallest = Math.max(...text.runs.map((run) => run.size)) * scale;
  const pitch = tallest * LINE_PITCH + text.lineSpace * scale;
  const texture = (run) => textureOf(run.texture ?? text.texture, scale, context);
  return {
    offset: inkOffset(text, fonts, { scale, pitch }),
    runs: trimmed.runs.map((run, index) =>
      templateRun(run, fonts[index], { scale, glow, texture: texture(run) }),
    ),
    extras: (text.extras ?? []).map((extra) => ({
      offset: { dx: extra.offset.x * scale, dy: extra.offset.y * scale },
      runs: copyRuns(trimmed.runs, fonts, extra.style, { scale, context }),
    })),
    layout: {
      align: text.align,
      charSpacing: round(clamp(text.charSpace * scale, -500, 500)),
      lineSpacing: round(clamp(text.lineSpace * scale, -500, 500)),
    },
    background: backgroundShape(text, box),
  };
}
