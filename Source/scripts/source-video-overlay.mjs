// VideoOverlay recipes: a color video, optionally with a packed matte layer (<MultiLayer>
// .ml file), composited by the original Allpurpose BlendMode program. See
// docs/imported-video-overlays.md for the blend mapping and the evidence behind it.
import path from 'node:path';
import { read, decoded, downloads } from './source-resources.mjs';

export const blendShaderFile = path.join(
  downloads,
  'filter/3_Allpurpose_BlendMode/Data/Allpurpose BlendMode.frag',
);
// VideoOverlay/Layer BlendType -> the original program's `Blend` id (BlendFunc in the .frag).
// The ids observed in the downloaded packs coincide with that program's numbering.
export const blendModes = {
  0: 'normal',
  2: 'multiply',
  6: 'lighten',
  8: 'colorDodge',
  9: 'linearDodge',
};
const textureBudget = 64 * 1024 * 1024;

/** Status for filter.xml roots that are not a single GPU program, or undefined. */
export function definitionStatus(definition) {
  if (/<HumanSegment\b/.test(definition)) return 'requires-human-segmentation';
  if (/<VideoOverlay\b/.test(definition)) return 'videooverlay';
  if (/<SensetimeSticker\b/.test(definition)) return 'requires-face-landmarks';
  if (/<Astral\b/.test(definition)) return 'astral';
  if (/<SVGOverlay\b/.test(definition)) return 'svg-overlay';
  if (/<ImageAlphaTrans\b/.test(definition)) return 'image-alpha-transition';
  if (/<LutFile>/.test(definition)) return 'lut';
  const configs = definition.match(/<ConfigFile>[^<]+<\/ConfigFile>/g) ?? [];
  if (!configs.length) return 'no-gpu-config';
  if (configs.length > 1) return 'multi-pass-definition';
  return undefined;
}

function finder(all) {
  return (name) =>
    name && all.find((file) => path.basename(file).toLowerCase() === name.trim().toLowerCase());
}
function layerRecords(file) {
  if (!file || path.extname(file).toLowerCase() !== '.ml') return [];
  return [...read(file).matchAll(/<Layer\s+([^>]+?)\/?>/g)].map((match) =>
    Object.fromEntries(
      [...match[1].matchAll(/(\w+)\s*=\s*"([^"]*)"/g)].map((pair) => [pair[1], pair[2]]),
    ),
  );
}
function layeredLayout(layer, { color, layers, find }) {
  if (layer.AlphaLayer !== '1') return { status: 'videooverlay-unsupported-layer' };
  const matte = find(layer.File);
  if (!matte) return { status: 'videooverlay-missing-media' };
  const blend = Number(layer.BlendType ?? 0);
  if (!(blend in blendModes)) return { status: `videooverlay-unmapped-blend:${blend}` };
  // A layer file equal to the color file carries only the matte (transition switch).
  const colorLayer = matte === color ? undefined : color;
  return { matte, color: colorLayer, layers, blend, blendSource: 'layer' };
}

// "Name_L0#RRGGBB.mp4" names a solid color layer whose alpha is the packed matte Name_L0.mp4.
function solidLayout(videoName, find, blend) {
  const match = videoName?.match(/^(.*)#([0-9a-f]{6})(\.\w+)$/i);
  if (!match) return;
  const matte = find(match[1] + match[3]);
  if (!matte) return { status: 'videooverlay-missing-media' };
  if (!(blend in blendModes)) return { status: `videooverlay-unmapped-blend:${blend}` };
  const solid = [0, 2, 4].map((at) => parseInt(match[2].slice(at, at + 2), 16) / 255);
  return { matte, solid, blend, blendSource: 'overlay' };
}

/**
 * Describes the media of a <VideoOverlay> definition. Returns {status} when the pack is not
 * representable, otherwise {matte?, color?, blend, blendSource}.
 */
export function videoOverlayLayout(definition, all) {
  const find = finder(all);
  const tag = (name) => definition.match(new RegExp(`<${name}>([^<]+)</${name}>`))?.[1];
  if (/<Resolution>/.test(definition)) return { status: 'videooverlay-resolution-variants' };
  const solid = solidLayout(tag('VideoFile'), find, Number(tag('BlendType')));
  if (solid) return solid;
  const color = find(tag('VideoFile'));
  if (!color) return { status: 'videooverlay-missing-media' };
  const layerFile = find(tag('MultiLayer'));
  const layers = layerRecords(layerFile);
  if (layers.length > 1) return { status: 'videooverlay-multiple-layers' };
  if (layers.length === 1) return layeredLayout(layers[0], { color, layers: layerFile, find });
  const blend = Number(tag('BlendType'));
  if (!(blend in blendModes)) return { status: `videooverlay-unmapped-blend:${blend}` };
  return { color, blend, blendSource: 'overlay' };
}

/** Status after probing media bounds, without writing anything. */
export function videoOverlayBounds(layout, probe) {
  const media = [layout.matte, layout.color].filter(Boolean).map(probe);
  if (
    media.length === 2 &&
    (media[0].width !== media[1].width || media[0].height !== media[1].height)
  )
    return 'videooverlay-layer-size-mismatch';
  const bytes = media.reduce((sum, item) => sum + item.width * item.height * 4, 0);
  return bytes > textureBudget ? 'videooverlay-exceeds-texture-budget' : 'importable';
}

function splitBlendProgram() {
  const source = decoded(blendShaderFile);
  const at = source.indexOf('vec4 FUNCNAME');
  if (at < 0) throw Error('Unexpected original blend program');
  return { library: source.slice(0, at), main: source.slice(at) };
}

// Scene inputs come first, then textures in order: [matte?, color?].
function layerColor(layout, colorInput) {
  if (layout.solid) return `vec3(${layout.solid.map((value) => value.toFixed(6)).join(',')})`;
  return layout.color ? `${colorInput}(uv).rgb` : '';
}
function effectAdapter(layout) {
  if (!layout.matte) return '';
  return (
    `vec4 packedLayer(vec2 uv){return vec4(${layerColor(layout, 'INPUT3')},INPUT2(uv).g);}\n` +
    '#undef INPUT2\n#define INPUT2(p) packedLayer(p)\n'
  );
}
function transitionAdapter(layout) {
  if (!layout.matte) throw Error('videooverlay-transition-without-matte');
  const rgb = layerColor(layout, 'INPUT4');
  const color = rgb ? `vec4(${rgb},INPUT3(uv).g*layerActive())` : 'vec4(0.)';
  return [
    'float layerProgress(){return clamp(PREFIX(global_time)/PREFIX(total_time),0.,1.);}',
    'float layerActive(){float p=layerProgress();return step(1e-4,p)*step(p,1.-1e-4);}',
    'vec2 layerUV(vec2 tc){vec2 size=vec2(float(PREFIX(TexWidth)),float(PREFIX(TexHeight)));' +
      'float scale=iResolution.y/iResolution.x>=size.y/size.x?iResolution.y/size.y:iResolution.x/size.x;' +
      'return texResize(tc,iResolution,size,scale);}',
    'float layerInside(vec2 uv){return step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);}',
    'vec4 switchedScene(vec2 tc){float p=layerProgress();vec2 uv=layerUV(tc);' +
      'float cut=mix(step(.5,p),INPUT3(uv).r,layerInside(uv)*layerActive());' +
      'if(p>=1.)cut=1.;return mix(INPUT1(tc),INPUT2(tc),cut);}',
    `vec4 packedLayer(vec2 uv){return ${color};}`,
    '#undef INPUT1\n#define INPUT1(p) switchedScene(p)',
    '#undef INPUT2\n#define INPUT2(p) packedLayer(p)\n',
  ].join('\n');
}

/**
 * Builds the program record for a layout. `store.video(file)` returns a texture group and
 * `store.source(file, role)` a provenance reference.
 */
export function videoOverlayProgram(layout, { sceneInputs, store }) {
  const textures = [layout.matte, layout.color].filter(Boolean).map((file) => store.video(file));
  const { library, main } = splitBlendProgram();
  const adapter = sceneInputs === 1 ? effectAdapter(layout) : transitionAdapter(layout);
  const size = textures[0];
  const preamble = [
    ['Premultiplied', 0],
    ['Blend', layout.blend],
    ['OverlayOpacity', 100],
    ['Opacity', 100],
    ['TexWidth', size.width],
    ['TexHeight', size.height],
  ]
    .map(([name, value]) => `#define param_${name} ${value}`)
    .join('\n');
  const sources = [store.source(blendShaderFile, 'compositor')];
  if (layout.layers) sources.push(store.source(layout.layers, 'layers'));
  return {
    body: library + adapter + main,
    preamble,
    inputs: Array.from({ length: sceneInputs + textures.length }, (_, i) => `INPUT${i + 1}`),
    textures,
    sources,
    blend: { type: layout.blend, mode: blendModes[layout.blend], source: layout.blendSource },
    adaptations: [
      'composited original video layers with the original Allpurpose BlendMode program',
      ...(layout.matte ? ['packed the matte layer green channel as the color layer alpha'] : []),
      ...(layout.solid ? ['expanded the named solid color layer as a constant'] : []),
      ...(sceneInputs === 2 ? ['switched scenes by the matte layer red channel'] : []),
    ],
  };
}
