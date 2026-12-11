// The host functions an effect script can call, as seen by the offline compiler.
// Each handler receives the compiler, the call expression, a function that
// evaluates the arguments, and the effect instance making the call.
import { CAST_TYPES, fail } from './source-script-parser.mjs';
import {
  binary,
  constant,
  convert,
  isNumeric,
  known,
  symbol,
  vectorSize,
} from './source-script-values.mjs';
import { construct, isMathBuiltin, mathBuiltin } from './source-script-builtins.mjs';
import { HOST_PARAMS, normalType } from './source-script-resources.mjs';
import { geometryOf } from './source-script-stages.mjs';
import { EMPTY, data } from './source-script-state.mjs';

const OK = () => constant(0, 'int');
const NO_OPS = [
  'LogInfo',
  'LogError',
  'LogWarn',
  'printf',
  'CreateRGBAInput',
  'SetMSAA',
  'SetClearBuffer',
  'SetDepthTest',
  'SetCullFace',
  'SetBlendType',
  // Channel order of host CPU uploads; bundled textures are decoded as RGBA already.
  'InputTypeMapSetIsBGR',
];
// Host services that need data the offline compiler cannot reproduce faithfully.
const BLOCKED = {
  GetMatChannel: 'cpu-image',
  GetHuamnSegmanetGrayResult: 'human-segmentation',
  GetHumanColorResult: 'human-segmentation',
  NLEEffectFilterGetAIResData: 'ai-data',
  NLEEffectFilterTransformChannels: 'ai-data',
  IFxlabMagicCVAIDataTransfer: 'ai-data',
  SetVertexAttribute: 'geometry',
  SetVertexCount: 'geometry',
  SetDrawType: 'geometry',
  GetDelaunayTriangleList: 'geometry',
  MaskBlend: 'mask-blend',
  MergeVideo: 'node-graph',
  CalSequenceFramePos: 'node-graph',
  IsExceedSequenceFramePos: 'node-graph',
  GetSequenceFrameSpecificIndex: 'texture-sequence',
  GetSpeedControlledFrame: 'speed-frames',
  GetRandNumber: 'random',
  GetRandomQueue: 'random',
  GetAudioIntensity: 'audio',
  ReadAEBodymovinFile: 'bodymovin',
  ReadImageSingle: 'file-input',
  ReadSvg: 'file-input',
  GetFolderPath: 'file-input',
};

function setParameter(c, fx, name, args, type) {
  const [key, ...values] = args();
  const vector = /^vec/.test(type);
  const v = !vector
    ? values[0]
    : values.length === 1
      ? c.coerce(values[0], type)
      : construct(type, values);
  if (name.startsWith('New')) fx.declared[c.string(key)] = type;
  c.setParameter(fx, c.string(key), v, type);
  return OK();
}
function setInput(c, e) {
  const value = c.evaluate(e.args[1]);
  if (value?.t !== 'data') fail('input data');
  c.input(e.args, value.ref);
  return OK();
}
const parameterSetters = Object.fromEntries(
  [
    ['Int', 'int'],
    ['Float', 'float'],
    ['Bool', 'bool'],
    ['Vec2', 'vec2'],
    ['Vec3', 'vec3'],
    ['Vec4', 'vec4'],
  ].flatMap(([suffix, type]) =>
    ['New', 'Set'].map((prefix) => [
      `${prefix}${suffix}Param`,
      (c, e, args, fx, name) => setParameter(c, fx, name, args, type),
    ]),
  ),
);

const HOST_CALLS = {
  ...parameterSetters,
  GetCurrentTime: () => symbol('floor(u_global_time*u_frame_rate+0.5)', 'int'),
  GetTotalTime: () => symbol('floor(u_total_time*u_frame_rate+0.5)', 'int'),
  GetFrameRate: () => HOST_PARAMS.frame_rate(),
  PREFIX: (c, e, args, fx) => {
    const arg = e.args[0];
    return c.parameter(fx, arg.x === 'id' ? arg.v : c.string(c.evaluate(arg)));
  },
  SET_PREFIX: (c, e, args, fx) => {
    const values = args();
    if (values.length === 2) {
      c.setParameter(fx, c.string(values[0]), values[1]);
      return OK();
    }
    const [target, key, v] = values;
    if (target?.t !== 'effect') fail('SET_PREFIX target');
    c.setParameter(c.fx(target.id), c.string(key), v);
    return OK();
  },
  Effect: (c, e) =>
    fail(/human/i.test(JSON.stringify(e.args)) ? 'human-segmentation' : 'native-effect'),
  // CPU images (OpenCV) become GPU images; resize and box blur become stages.
  GetMat: (c, e, args) => ({ t: 'mat', ref: c.dataRef(args()[0]) }),
  cv_resize: (c, e, args) => {
    const [source, , size] = args();
    if (source?.t !== 'mat') fail('cv_resize source');
    if (!isNumeric(size) || vectorSize(size.t) !== 2) fail('cv_resize size');
    const geometry = geometryOf(c.component(size, 0), c.component(size, 1));
    c.assign(e.args[1], { t: 'mat', ref: source.ref, geometry });
    return OK();
  },
  cv_blur: (c, e, args) => {
    const [source, , kernel] = args();
    if (source?.t !== 'mat' || !known(kernel)) fail('cv_blur arguments');
    const ref = c.boxBlur(source, kernel.c);
    c.assign(e.args[1], { t: 'mat', ref, geometry: source.geometry });
    return OK();
  },
  NewFboTexture: (c, e, args, fx) => {
    fx.fbos.push(undefined);
    return OK();
  },
  SwapFboTexture: (c, e, args, fx) => {
    const [index] = args();
    if (!known(index)) fail('time-dependent fbo');
    if (!fx.pending) fail('swap before render');
    fx.fbos[index.c] = fx.pending;
    return OK();
  },
  GetFboTextureNum: (c, e, args, fx) => {
    const [index] = args();
    if (!known(index) || !fx.fbos[index.c]) fail('unset fbo');
    return data(fx.fbos[index.c]);
  },
  GetDstFboTextureNum: (c, e, args) => {
    const [target] = args();
    if (target?.t !== 'effect') fail('GetDstFboTextureNum target');
    const out = c.fx(target.id).out;
    if (!out) fail('kernel output before run');
    return data(out);
  },
  FilterData: (c, e, args) => {
    const values = args();
    if (!values.length) return data(EMPTY);
    if (values[0]?.t === 'data') return values[0];
    if (values[0]?.t === 'mat') return data(values[0].ref);
    fail('FilterData source');
  },
  GetEmptyFilterData: () => data(EMPTY),
  SetInputFilterData: (c, e) => setInput(c, e),
  SetInputRGBData: (c, e) => setInput(c, e),
  SetInputRGBDataStatic: (c, e) => setInput(c, e),
  SetInputTextures: (c, e, args, fx) => {
    const index = c.evaluate(e.args[0]);
    if (!known(index)) fail('time-dependent input slot');
    c.textures.forEach((_, g) => {
      if (index.c + g < 8) fx.inputs[index.c + g] = { k: 'tex', g, f: 0 };
    });
    if (e.args[0].x === 'id') c.assign(e.args[0], constant(index.c + c.textures.length, 'int'));
    return OK();
  },
  GetVecTex: () => ({ t: 'textures' }),
  GetSize: (c, e, args) => {
    const [v] = args();
    if (v?.t === 'sequence') return constant(c.textures[v.g]?.count ?? 0, 'int');
    if (v?.t === 'array') return constant(v.items.length, 'int');
    fail('GetSize');
  },
  IntPtr: (c, e, args) => buffer(args, 'int'),
  FloatPtr: (c, e, args) => buffer(args, 'float'),
  DoEffect: (c, e, args) => c.doEffect(args()[0]),
  GLEffect: (c, e, args) => ({ t: 'effect', id: c.child(c.string(args()[0])) }),
  Prepare: (c, e, args) => {
    const [target, w, h] = args();
    if (target?.t !== 'effect') fail('Prepare target');
    if (c.fx(target.id).def.script?.functions.has('Prepare'))
      c.withEffect(target.id, () =>
        c.callUser('Prepare', [w, h, binary('*', w, constant(4, 'int'))]),
      );
    return OK();
  },
  Base_Prepare: (c, e, args, fx) => {
    const [w, h] = args();
    fx.geometry = geometryOf(w, h);
    return OK();
  },
  Running: (c, e, args) => {
    const [target, background, foreground, destination, w, h] = args();
    if (target?.t !== 'effect') fail('Running target');
    if (background?.t !== 'data' || foreground?.t !== 'data') fail('Running inputs');
    c.run(target.id, background, foreground, destination, w, h);
    return OK();
  },
};
HOST_CALLS.GetDstFboTextureNumDepth = HOST_CALLS.GetDstFboTextureNum;

function buffer(args, type) {
  const [n] = args();
  if (!known(n)) fail('time-dependent buffer');
  return { t: 'array', items: Array.from({ length: n.c }, () => constant(0, type)) };
}

export const hostMethods = {
  string(v) {
    if (v?.t !== 'string') fail('expected parameter name');
    return v.c;
  },
  dataRef(v) {
    if (v?.t === 'data' || v?.t === 'mat') return v.ref;
    fail('image source');
  },
  // SetInputFilterData(index, data) advances its index argument like the host's reference.
  input(args, value) {
    const index = this.evaluate(args[0]);
    if (!known(index)) fail('time-dependent input slot');
    if (index.c < 0 || index.c >= 8) fail('input slot');
    this.fx().inputs[index.c] = value;
    if (['id', 'mem', 'idx'].includes(args[0].x))
      this.assign(args[0], constant(index.c + 1, 'int'));
    return index.c;
  },
  call(e) {
    const name = typeof e.f === 'string' ? e.f : fail('indirect call');
    const args = () => e.args.map((a) => this.evaluate(a));
    // The host's spline is used even where a script carries its own (identical) copy.
    if (name === 'KeySpline') return mathBuiltin(name, args());
    const user = this.fx().def.script?.functions.get(name);
    if (user?.some((f) => f.params.length === e.args.length))
      return this.callUser(name, args(), e.args);
    if (BLOCKED[name]) fail(BLOCKED[name]);
    if (NO_OPS.includes(name)) {
      args();
      return OK();
    }
    if (isMathBuiltin(name)) {
      const result = mathBuiltin(name, args());
      if (result) return result;
    }
    if (CAST_TYPES.has(name)) return convert(args()[0], normalType(name));
    if (/^[iub]?vec[234]$/.test(name)) return construct(name, args());
    if (/\[\]$/.test(name)) return { t: 'array', items: args() };
    if (HOST_CALLS[name]) return HOST_CALLS[name](this, e, args, this.fx(), name);
    fail(`unsupported:${name}`);
  },
};
