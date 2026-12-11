import fs from 'node:fs';
import path from 'node:path';
import { parseXml, child, find, children } from './source-titles/xml-tree.mjs';
import { rgbColor, round, shadowOffset } from './source-titles/units.mjs';

const root = process.argv[2];
const read = (file) =>
  fs.readFileSync(path.join(root, 'configs', file), 'utf8').replace(/^\uFEFF/, '');
const json = (file) => JSON.parse(read(file));
const attr = (node) => node?.attributes ?? {};

function gradient(values, stops) {
  if (+values.Enable !== 1) return undefined;
  return {
    angle: +values.Angle,
    stops: stops.map(({ Color, Pos }) => [Number(Pos), rgbColor(Color)]),
  };
}

function passes(face, border, shadow, fillGradient, borderGradient, offset) {
  const output = [];
  const add = (paint, color, width, grad, dx = 0, dy = 0) => {
    if (+paint.Enable !== 1 || +paint.Alpha === 0) return;
    output.push({
      color: rgbColor(color),
      opacity: round(+paint.Alpha / 255),
      width,
      blur: +paint.BlurRadius || 0,
      dx: offset.x + dx,
      dy: offset.y + dy,
      gradient: grad,
    });
  };
  const delta = shadowOffset(shadow.Direction, +shadow.Distance || 0);
  add(shadow, shadow.Color, 0, undefined, delta.dx, delta.dy);
  if (+border.Size > 0) add(border, border.Color1 ?? border.Color, +border.Size, borderGradient);
  add(face, face.Color1, 0, fillGradient);
  return output;
}

// Face textures referenced by these designs are absent from the installed preset folders.
// These tonal ramps approximate their previews while keeping arbitrary text editable.
const textureTones = {
  'Cinematic Title 05': ['#a8c4d2', '#8299a9', '#263744', '#506170'],
  'Cinematic Title 08': ['#101010', '#252525', '#080808'],
  'Metal Title 02': ['#191919', '#373737', '#151515'],
  'Graffiti Title 11': ['#ac2927', '#df5426', '#b92e24'],
  'Neon Title 01': ['#69f600', '#e0ff00', '#44b100'],
  'Vintage Title 01': ['#ffffff', '#eeeeee', '#ffffff'],
  'Vintage Title 02': ['#080808', '#151515', '#050505'],
};

function ramp(colors, angle = 270) {
  return { angle, stops: colors.map((color, i) => [(100 * i) / (colors.length - 1), color]) };
}

function art(name) {
  const xml = parseXml(read('TextArt/' + name + '/data.xml'));
  const basePixel = +attr(find(xml, 'TextNode')).BasePixel || 100;
  const param = find(xml, 'TextParam');
  const chars = find(param, 'CharData');
  const fg = child(param, 'Gradient');
  const grad = (node) => gradient(attr(node), children(node, 'ColorPos').map(attr));
  const layers = [...children(child(param, 'ExternAttr'), 'Layer')].reverse();
  return [...layers, chars].flatMap((layer) => {
    const face = child(layer, 'Face');
    const border = child(layer, 'Border');
    const values = { ...attr(face), Color1: attr(face).Color1 ?? attr(find(face, 'Color')).value };
    const main = layer === chars;
    const pos = attr(main ? find(param, 'TextData') : layer);
    const g = attr(fg);
    let fill = main
      ? gradient(
          g,
          Array.from({ length: +g.Count || 0 }, (_, i) => ({
            Pos: g['Pos' + (i + 1)],
            Color: g['Color' + (i + 1)],
          })),
        )
      : grad(child(face, 'Gradient'));
    if (main && +attr(child(param, 'Texture')).Enable && textureTones[name])
      fill = ramp(textureTones[name]);
    return passes(
      values,
      attr(border),
      attr(child(layer, 'Shadow')),
      fill,
      grad(child(border, 'Gradient')),
      { x: ((+pos.OffsetX || 0) * 100) / basePixel, y: ((+pos.OffsetY || 0) * 100) / basePixel },
    );
  });
}

// Legacy gradient directions use indexed angles and implicit, evenly spaced stops.
function legacyGradient(value) {
  if (!value?.Enable) return undefined;
  const colors = value.ColorPos;
  const implicit = colors.every((stop) => !Number(stop.Pos));
  return gradient(
    { ...value, Angle: 90 + Number(value.Angle) * 45 },
    colors.map((stop, i) => ({
      ...stop,
      Pos: implicit ? (100 * i) / Math.max(1, colors.length - 1) : stop.Pos,
    })),
  );
}

function basic(name) {
  const style = JSON.parse(json('TextStyle/' + name + '.conf').TextStyle);
  const { Basic: b, Border, Shadow } = style.TextData[0];
  const layers = passes(
    { ...b, Alpha: b.TextAlpha, BlurRadius: b.TextBlurRadius, Color1: b.TextColor[0].Color },
    Border,
    Shadow,
    legacyGradient(style.Gradient),
    legacyGradient(Border.Gradient),
    { x: 0, y: 0 },
  );
  const face = layers.at(-1);
  if (+b.Enable && +b.TextAlpha) {
    face.blur = 0;
    switch (+b.Effect) {
      case 31: // Hollow pink lettering
        face.width = 2.3;
        layers.splice(0, layers.length - 1);
        break;
      case 36:
      case 26:
      case 9: {
        const tones = {
          36: ['#ffffff', '#aaaaaa', '#505050'],
          26: ['#0055ff', '#0039a6', '#128aff'],
          9: ['#cccccc', '#666666', '#aaaaaa'],
        };
        face.gradient = ramp(tones[b.Effect]);
        break;
      }
      case 19:
        face.gradient = ramp(['#ff001c', '#741063', '#0021ff'], 0);
        break;
      case 6:
      case 7:
        if (face.gradient) face.gradient.angle = 35;
        break;
    }
  }
  // Directions 8 and above are projected shadows/reflections under the baseline.
  if (+Shadow.Enable && +Shadow.Direction >= 8) {
    const reflection = {
      color: rgbColor(Shadow.Color),
      opacity: round(Shadow.Alpha / 255),
      width: 0,
      blur: 0,
      dx: 0,
      dy: 0,
      reflection: true,
    };
    if (+b.Effect === 31) layers.unshift(reflection);
    else layers[0] = reflection;
  }
  return layers;
}

const catalog = ['TextStyle', 'TextArt'].flatMap((group) =>
  json(group + '/default_setting.json').map(({ title }) => {
    const none = title === 'Text_style_none';
    const layers = none ? [] : group === 'TextArt' ? art(title) : basic(title);
    return {
      name: none ? 'None' : title,
      style: none ? 'plain' : 'lettering-' + title.toLowerCase().replaceAll(' ', '-'),
      color: layers.at(-1)?.color ?? '#ffffff',
      layers,
    };
  }),
);
fs.writeFileSync(
  new URL('../src/features/inspector/title/lettering.json', import.meta.url),
  JSON.stringify(catalog),
);
