// Text styling from an XML design's caption (NLETitleArray), in stored units.
import { child, children, find, findAll, parseXml } from './xml-tree.mjs';
import { finite } from './units.mjs';

/** Older captions store text as UTF-16BE hex; newer ones store it directly. */
export function captionString(value) {
  const text = String(value ?? '');
  if (!/^(?:[0-9A-F]{4})+$/.test(text)) return text;
  let decoded = '';
  for (let i = 0; i < text.length; i += 4)
    decoded += String.fromCharCode(parseInt(text.slice(i, i + 4), 16));
  return /[\u0000-\u0008\u000e-\u001f]/.test(decoded) ? text : decoded;
}

const on = (element) =>
  element && element.attributes.Enable !== '0' && element.attributes.Enable !== undefined;

/** A gradient listed as ColorPos children (borders use this form). */
function stopsGradient(element) {
  if (!on(element)) return undefined;
  const stops = children(element, 'ColorPos').map((stop) => ({
    offset: finite(stop.attributes.Pos) / 100,
    color: finite(stop.attributes.Color),
  }));
  return stops.length >= 2 ? { angle: finite(element.attributes.Angle), stops } : undefined;
}

function border(element) {
  const a = element?.attributes ?? {};
  if (!on(element) || !(finite(a.Size) > 0)) return undefined;
  return {
    size: finite(a.Size),
    color: finite(a.Color1, 0xffffff),
    alpha: finite(a.Alpha, 255) / 255,
    blur: finite(a.BlurRadius),
    gradient: stopsGradient(child(element, 'Gradient')),
  };
}

/** Caption texture image: FillMode 0 stretches it over the text, 1 tiles it. */
function texture(element) {
  const a = element?.attributes ?? {};
  const file = String(a.TextureImagePath ?? '').replace(/^%TemplatePath%[\\/]/i, '');
  if (!on(element) || !['0', '1'].includes(a.FillMode) || !file) return undefined;
  return { file, fill: a.FillMode === '1' ? 'tile' : 'stretch' };
}

function shadow(element) {
  const a = element?.attributes ?? {};
  if (!on(element)) return undefined;
  return {
    color: finite(a.Color),
    alpha: finite(a.Alpha, 255) / 255,
    blur: finite(a.BlurRadius),
    distance: finite(a.Distance),
    direction: finite(a.Direction, 3),
  };
}

function gradient(element) {
  const a = element?.attributes ?? {};
  if (!on(element)) return undefined;
  const count = finite(a.Count, 2);
  const stops = Array.from({ length: count }, (_, i) => ({
    offset: finite(a[`Pos${i + 1}`], i ? 100 : 0) / 100,
    color: finite(a[`Color${i + 1}`], 0xffffff),
  }));
  return stops.length >= 2 ? { angle: finite(a.Angle), stops } : undefined;
}

function runIssues(face, borderElement) {
  const issues = [];
  const a = face?.attributes ?? {};
  if (finite(a.Effect)) issues.push(`text effect ${a.Effect}`);
  if (finite(a.ColorCount, 1) > 1) issues.push('multi-color fill');
  if (on(borderElement) && on(child(borderElement, 'Texture'))) issues.push('texture');
  return issues;
}

function charRun(data, fill) {
  const font = child(data, 'Font')?.attributes ?? {};
  const face = child(data, 'Face');
  const faceOn = face?.attributes.Enable !== '0';
  const a = face?.attributes ?? {};
  // A disabled face with a border is hollow text: the run stays visible without its face.
  const hollow = !faceOn && Boolean(border(child(data, 'Border')));
  return {
    run: {
      hollow,
      text: captionString(data.attributes.Title).replace(/\r\n?/g, '\n'),
      font: captionString(font.FontName),
      size: finite(font.Size, 72),
      bold: font.Bold === '1',
      italic: font.Italic === '1',
      color: finite(a.Color1, 0xffffff),
      alpha: faceOn || hollow ? finite(a.Alpha, 255) / 255 : 0,
      blur: finite(a.BlurRadius),
      gradient: fill,
      border: border(child(data, 'Border')),
      shadow: shadow(child(data, 'Shadow')),
    },
    issues: runIssues(face, child(data, 'Border')),
    spacing: [finite(data.attributes.RowSpace), finite(data.attributes.LineSpace)],
  };
}

/** A caption backing shape that actually paints (most store a fully transparent one). */
function visibleShape(item) {
  const painted = (element, width = 1) =>
    element?.attributes.ColorEnable === '1' &&
    width > 0 &&
    finite(child(element, 'SingleColor')?.attributes.A) > 0;
  const border = find(item, 'ShapeBorder');
  return (
    painted(find(item, 'ShapeFace')) || painted(border, finite(border?.attributes.BorderWidth))
  );
}

function itemIssues(item, textParam, textData) {
  const issues = [];
  if (visibleShape(item)) issues.push('caption shape');
  const surface = child(textParam, 'Texture');
  if (on(surface) && !texture(surface)) issues.push('texture');
  if (textData.some((data) => finite(data.attributes.Radius))) issues.push('curved text path');
  if (textData.some((data) => finite(data.attributes.Angle))) issues.push('text angle');
  return issues;
}

const alignments = { 0: 'left', 1: 'center', 2: 'right' };

/** Runs of one caption item; later items start on a new line. */
function itemRuns(item, index) {
  const textParam = find(item, 'TextParam');
  const textData = children(textParam, 'TextData');
  const fill = gradient(child(textParam, 'Gradient'));
  const parsed = textData.flatMap((data) =>
    children(data, 'CharData').map((char) => charRun(char, fill)),
  );
  if (index > 0 && parsed.length) parsed[0].run.text = `\n${parsed[0].run.text}`;
  return {
    parsed,
    align: alignments[textData[0]?.attributes.Align],
    texture: texture(child(textParam, 'Texture')),
    issues: itemIssues(item, textParam, textData),
  };
}

/** Parsed caption text, or undefined when the caption has no visible characters. */
export function xmlText(captionXml) {
  const items = findAll(parseXml(captionXml), 'NLETitleItem').map(itemRuns);
  const parsed = items.flatMap((item) => item.parsed);
  const runs = parsed.map((item) => item.run);
  const issues = [
    ...items.flatMap((item) => item.issues),
    ...parsed.flatMap((item) => item.issues),
  ];
  const spacing = parsed.at(-1)?.spacing ?? [0, 0];
  const align = items.map((item) => item.align).findLast(Boolean) ?? 'center';
  if (items.length > 1) issues.push('multiple caption items');
  if (!runs.some((run) => run.text.trim() && run.alpha > 0)) return undefined;
  return {
    runs,
    align,
    // RowSpace is character spacing in percent of the font size. LineSpace values do not match
    // the covers in any unit tried, so lines keep the default pitch.
    charSpace: (spacing[0] / 100) * runs[0].size,
    lineSpace: 0,
    texture: items.map((item) => item.texture).find(Boolean),
    issues: [...new Set(issues)],
  };
}
