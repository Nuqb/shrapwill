// Render stages recorded by the offline script compiler, the host's built-in
// multi-pass kernels, and the final pass list written to the effects manifest.
import { fail } from './source-script-parser.mjs';
import {
  NOMINAL,
  binary,
  constant,
  helperDefinitions,
  known,
  literal,
  nominal,
  parameterText,
  symbol,
} from './source-script-values.mjs';
import { keySplineGlsl } from './source-script-builtins.mjs';
import { HOST_PARAMS, configDefault, sampledInputs } from './source-script-resources.mjs';
import { SCENE, data } from './source-script-state.mjs';

const MAX_STAGES = 32;
const MAX_RECORDED_STAGES = 96;
export const NATIVE_KERNELS = ['Bloom', 'DualKawaseBlur', 'Beam Eclosion'];
// Shrapwill-provided helper stages: a per-frame selector and an OpenCV-style box filter.
export const SELECT_BODY = 'vec4 FUNCNAME(vec2 tc){return PREFIX(choose)?INPUT1(tc):INPUT2(tc);}';
export const BOX_BODY =
  'vec4 FUNCNAME(vec2 tc){vec2 px=1.0/iResolution.xy;vec4 sum=vec4(0.0);for(int y=0;y<PREFIX(ky);y++)for(int x=0;x<PREFIX(kx);x++)sum+=INPUT1(tc+(vec2(float(x),float(y))-0.5*vec2(float(PREFIX(kx)-1),float(PREFIX(ky)-1)))*px);return sum/float(PREFIX(kx)*PREFIX(ky));}';
const int = (n) => ({ v: constant(n, 'int'), type: 'int' });
const [zero, one, two] = [int(0), int(1), int(2)];

// Geometry: { scale } relative to the output, or a landscape { size } that flips for portrait.
export function geometryOf(w, h) {
  if (w.g && h.g && w.g.axis === 'x' && h.g.axis === 'y' && Math.abs(w.g.k - h.g.k) < 1e-9)
    return { scale: w.g.k };
  if (known(w) && known(h)) return { size: [Math.trunc(w.c), Math.trunc(h.c)] };
  const [nw, nh] = [nominal(w), nominal(h)];
  if (nw !== undefined && nh !== undefined && Math.abs(nw / NOMINAL[0] - nh / NOMINAL[1]) < 1e-6)
    return { scale: nw / NOMINAL[0] };
  fail('stage size');
}
function halve(geometry, levels) {
  if (geometry.scale !== undefined) return { scale: geometry.scale / 2 ** levels };
  return { size: geometry.size.map((v) => Math.max(1, Math.floor(v / 2 ** levels))) };
}
function sizeValues(geometry) {
  if (geometry.scale !== undefined) {
    const s = literal(geometry.scale);
    return [
      symbol(`max(1.0,floor(originalResolution.x*${s}))`, 'float', {
        n: Math.floor(NOMINAL[0] * geometry.scale),
      }),
      symbol(`max(1.0,floor(originalResolution.y*${s}))`, 'float', {
        n: Math.floor(NOMINAL[1] * geometry.scale),
      }),
    ];
  }
  const [w, h] = geometry.size.map((v) => `${v}.0`);
  return [
    symbol(`(originalResolution.x>originalResolution.y?${w}:${h})`, 'float', {
      n: geometry.size[0],
    }),
    symbol(`(originalResolution.x>originalResolution.y?${h}:${w})`, 'float', {
      n: geometry.size[1],
    }),
  ];
}
export const outputSize = () => [
  symbol('originalResolution.x', 'int', { n: NOMINAL[0], g: { axis: 'x', k: 1 } }),
  symbol('originalResolution.y', 'int', { n: NOMINAL[1], g: { axis: 'y', k: 1 } }),
];
const count = (value, label) => {
  const n = nominal(value);
  if (n === undefined) fail(`time-dependent ${label}`);
  return Math.trunc(Number(n));
};

export const stageMethods = {
  emit(fx, inputs, extra = {}, geometry = fx.geometry, format) {
    const defines = {};
    if (!fx.def.top) {
      for (const param of fx.def.config.PARAMS ?? []) {
        const value = configDefault(param);
        if (value) defines[param.NAME] = value;
      }
      const [w, h] = sizeValues(geometry);
      if (/PREFIX\(\s*uViewSizeWidth\s*\)/.test(fx.def.body) || defines.uViewSizeWidth) {
        defines.uViewSizeWidth = { v: w, type: 'float' };
        defines.uViewSizeHeight = { v: h, type: 'float' };
      }
    }
    if (/PREFIX\(\s*orig_roi\s*\)/.test(fx.def.body) && !fx.params.has('orig_roi'))
      defines.orig_roi = { v: constant([0, 0, 1, 1], 'vec4'), type: 'vec4' };
    for (const [name, value] of fx.params) defines[name] = value;
    Object.assign(defines, extra);
    if (this.state.stages.length >= MAX_RECORDED_STAGES) fail('too-many-stages');
    this.state.stages.push({ fx: fx.id, inputs, geometry, format, defines });
    return { k: 'stage', i: this.state.stages.length - 1 };
  },
  // Unset slots: the effect's source, then (for the script's own effect) its textures.
  inputsFor(fx) {
    const slots = Math.max(
      fx.inputs.length,
      fx.def.top ? 1 + this.textures.length : 2,
      sampledInputs(fx.def.body),
    );
    if (slots > 8) fail('too-many-inputs');
    return Array.from({ length: slots }, (_, slot) => {
      if (fx.inputs[slot]) return fx.inputs[slot];
      if (slot === 0) return fx.source;
      if (fx.def.top && slot - 1 < this.textures.length) return { k: 'tex', g: slot - 1, f: 0 };
      return fx.def.top ? SCENE : fx.background;
    });
  },
  doEffect(destination) {
    const fx = this.fx();
    const ref = this.emit(fx, this.inputsFor(fx));
    this.route(fx, ref, destination);
    return constant(0, 'int');
  },
  route(fx, ref, destination) {
    fx.out = ref;
    fx.pending = ref;
    if (destination?.ref?.k === 'dst' && destination.ref.fx === this.top) this.state.final = ref;
  },
  /** Running(effect, background, foreground, destination, width, height). */
  run(fxId, background, foreground, destination, w, h) {
    const fx = this.fx(fxId);
    fx.geometry = geometryOf(w, h);
    fx.source = foreground.ref;
    fx.background = background.ref;
    let out;
    if (fx.def.script?.functions.has('Running')) {
      const pitch = binary('*', w, constant(4, 'int'));
      const own = data({ k: 'dst', fx: fxId });
      this.withEffect(fxId, () =>
        this.callUser('Running', [background, foreground, own, w, h, pitch]),
      );
      out = fx.out;
      if (!out) fail(`kernel-without-output:${fx.def.name}`);
    } else if (NATIVE_KERNELS.includes(fx.def.name)) out = this.native(fx);
    else out = this.emit(fx, [foreground.ref, background.ref]);
    this.route(fx, out, destination);
  },
  // Kernels whose passes the host builds natively from their parameters.
  native(fx) {
    if (fx.def.name === 'Bloom') return this.bloom(fx);
    if (fx.def.name === 'DualKawaseBlur') return this.dualKawase(fx);
    return this.eclosion(fx);
  },
  bloom(fx) {
    const G = fx.geometry;
    const layers = Math.min(8, Math.max(1, count(this.parameter(fx, 'layers'), 'bloom layers')));
    const intensity = { v: this.parameter(fx, 'intensity'), type: 'float' };
    const size = (levels) => {
      const [w, h] = sizeValues(halve(G, levels));
      return {
        source_width: { v: w, type: 'float' },
        source_height: { v: h, type: 'float' },
        intensity,
      };
    };
    const downs = [];
    let previous = fx.source;
    for (let level = 1; level <= layers; level++) {
      const values = { ...size(level - 1), downsample: one, upsample: zero };
      previous = this.emit(fx, [previous], values, halve(G, level), 'rgba16f');
      downs.push(previous);
    }
    for (let level = layers - 1; level >= 0; level--) {
      const values = { ...size(level + 1), downsample: zero, upsample: one };
      const inputs = [level ? downs[level - 1] : fx.source, previous];
      previous = this.emit(fx, inputs, values, halve(G, level), 'rgba16f');
    }
    return previous;
  },
  dualKawase(fx) {
    const G = fx.geometry;
    const iterations = Math.min(
      8,
      Math.max(0, count(this.parameter(fx, 'uIterations'), 'blur iterations')),
    );
    const [w, h] = sizeValues(G);
    const view = {
      uViewSizeWidth: fx.params.get('uViewSizeWidth') ?? { v: w, type: 'float' },
      uViewSizeHeight: fx.params.get('uViewSizeHeight') ?? { v: h, type: 'float' },
      uIterations: int(iterations),
    };
    if (!iterations)
      return this.emit(fx, [fx.source], { ...view, calLayer: two, curIteration: zero }, G);
    let previous = fx.source;
    for (let i = 0; i < iterations; i++) {
      const values = { ...view, calLayer: zero, curIteration: int(i) };
      previous = this.emit(fx, [previous], values, halve(G, i + 1));
    }
    for (let i = 0; i < iterations; i++) {
      const values = { ...view, calLayer: one, curIteration: int(i) };
      previous = this.emit(fx, [previous], values, halve(G, iterations - 1 - i));
    }
    return previous;
  },
  eclosion(fx) {
    const iterations = fx.params.has('uIterations')
      ? Math.min(4, Math.max(1, count(fx.params.get('uIterations').v, 'eclosion iterations')))
      : 1;
    const colors = {
      uChangeColor: fx.params.get('uChangeColor') ?? zero,
      color_r: fx.params.get('color_r') ?? int(255),
      color_g: fx.params.get('color_g') ?? int(255),
      color_b: fx.params.get('color_b') ?? int(255),
    };
    let previous = fx.source;
    for (let i = 0; i < iterations; i++)
      for (const horizontal of [zero, one])
        previous = this.emit(fx, [previous], { ...colors, uHorizontal: horizontal }, fx.geometry);
    return previous;
  },
  // cv_blur on a host image, at the image's (possibly resized) size.
  boxBlur(source, [kx, ky]) {
    const fx = this.fx(this.boxFilter);
    const geometry =
      source.geometry ??
      (source.ref.k === 'stage' ? this.state.stages[source.ref.i].geometry : { scale: 1 });
    const size = { kx: int(Math.max(1, kx)), ky: int(Math.max(1, ky)) };
    return this.emit(fx, [source.ref], size, geometry);
  },

  /** The stages the output depends on, as manifest passes. */
  assemble() {
    const final = this.state.final;
    if (!final) fail('no-output');
    if (final.k !== 'stage') fail('output is not rendered');
    const keep = new Set();
    const visit = (ref) => {
      if (ref.k !== 'stage' || keep.has(ref.i)) return;
      keep.add(ref.i);
      this.state.stages[ref.i].inputs.forEach(visit);
    };
    visit(final);
    const order = [...keep].sort((a, b) => a - b);
    if (order.length > MAX_STAGES) fail('too-many-stages');
    const position = new Map(order.map((index, i) => [index, i]));
    const provides = new Set();
    const passes = order.map((index) => this.pass(this.state.stages[index], position, provides));
    const files = [...this.usedKernels].flatMap((k) => [k.frag, k.script].filter(Boolean));
    return { passes, provides, files };
  },
  pass(stage, position, provides) {
    const owner = this.fx(stage.fx);
    const body = owner.def.body;
    if (!body) fail(`kernel-without-shader:${owner.def.name}`);
    const inputs = stage.inputs.map((ref) => this.inputNumber(ref, position));
    // Bind every input the shader samples so all renderers see the same textures.
    while (inputs.length < sampledInputs(body)) inputs.push(0);
    const lines = [];
    for (const [name, entry] of Object.entries(stage.defines)) {
      if (owner.def.top) provides.add(name);
      lines.push(
        `#undef param_${name}`,
        `#define param_${name} ${parameterText(entry.v, entry.type)}`,
      );
    }
    this.checkParameters(owner, body, stage.defines);
    const header = lines.join('\n');
    const helpers = helperDefinitions(header);
    const spline = /hostKeySpline\(/.test(header + helpers) ? keySplineGlsl : '';
    const geometry =
      stage.geometry.scale === undefined
        ? { size: stage.geometry.size }
        : stage.geometry.scale === 1
          ? {}
          : { scale: stage.geometry.scale };
    return {
      body: `${header}\n${spline}${helpers}\n${body}`,
      inputs,
      ...geometry,
      ...(stage.format ? { format: stage.format } : {}),
    };
  },
  inputNumber(ref, position) {
    if (ref.k === 'scene' || ref.k === 'empty') return 0;
    if (ref.k === 'stage') return -position.get(ref.i) - 1;
    if (ref.k === 'tex') {
      const group = this.textures[ref.g];
      if (!group) fail('missing texture input');
      if (ref.f !== 0 || group.count !== 1) fail('texture-sequence');
      if (2 + ref.g > 8) fail('too-many-inputs');
      return 2 + ref.g;
    }
    fail(`input ${ref.k}`);
  },
  checkParameters(owner, body, defines) {
    const configured = (name) =>
      owner.def.top && (owner.def.config.PARAMS ?? []).some((c) => c.NAME === name);
    const code = body.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    const unresolved = [...code.matchAll(/PREFIX\(\s*(\w+)\s*\)/g)]
      .map((m) => m[1])
      .filter((name) => !(name in defines) && !HOST_PARAMS[name] && !configured(name));
    if (unresolved.length) fail(`kernel-parameter:${owner.def.name}:${unresolved[0]}`);
  },
};
