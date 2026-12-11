import assert from 'node:assert/strict';
import test from 'node:test';
import { CompileError, compileScript } from './source-script-compiler.mjs';
import { parse } from './source-script-parser.mjs';

const BODY = 'vec4 FUNCNAME(vec2 tc){return INPUT1(tc)*float(PREFIX(uStep));}';
const config = (extra = {}) => ({ NAME: 'Test', PARAMS: [], ...extra });
const compile = (script, options = {}) =>
  compileScript({ script, body: options.body ?? BODY, config: config(options.config) });
const running = (body) => `
void NewCustomizeParameter(){ NewIntParam("uStep", 0); NewFboTexture(); }
int Running(FilterData src_bg_data, FilterData src_fg_data, FilterData dst_data,
            int nOutWidth, int nOutHeight, int nOutPitch) {
  FilterData emptyOut;
  int nInputIndex = 0;
  ${body}
}`;
const define = (pass, name) => pass.body.match(new RegExp(`#define param_${name} (.*)`))?.[1];
const reason = (run) => {
  try {
    run();
  } catch (error) {
    if (error instanceof CompileError) return error.message;
    throw error;
  }
  return 'compiled';
};

test('parses declarations, arrays, casts and ternaries', () => {
  const program = parse(`
    const vec2 points[3] = {vec2(0.0, 1.0), vec2(1.0, 0.0)};
    float f(float x[], int n) { return n > 1 ? (float)n : x[0]; }`);
  assert.equal(program.globals.length, 1);
  assert.equal(program.functions.get('f')[0].params.length, 2);
});

test('a single DoEffect becomes one stage with constant parameters', () => {
  const { passes, provides } = compile(
    running(
      'SetIntParam("uStep", 2); SetInputFilterData(nInputIndex, src_fg_data); return DoEffect(dst_data);',
    ),
  );
  assert.equal(passes.length, 1);
  assert.deepEqual(passes[0].inputs, [0]);
  assert.equal(define(passes[0], 'uStep'), '2');
  assert.ok(provides.has('uStep'));
});

test('per-frame arithmetic becomes a GLSL expression of the clip time', () => {
  const { passes } = compile(
    running(`
      float t = float(GetCurrentTime()) / GetFrameRate();
      SetFloatParam("uMix", t * 0.5);
      return DoEffect(dst_data);`).replace('NewFboTexture();', 'NewFloatParam("uMix", 0.0);'),
    { body: 'vec4 FUNCNAME(vec2 tc){return INPUT1(tc)*PREFIX(uMix)*float(PREFIX(uStep));}' },
  );
  assert.match(define(passes[0], 'uMix'), /u_global_time\*u_frame_rate/);
});

test('swapped intermediate textures connect stages', () => {
  const { passes } = compile(
    running(`
      SetInputFilterData(nInputIndex, src_fg_data);
      DoEffect(emptyOut);
      SwapFboTexture(0);
      FilterData blurred = FilterData(GetFboTextureNum(0), nOutWidth, nOutHeight, nOutPitch);
      nInputIndex = 0;
      SetInputFilterData(nInputIndex, src_fg_data);
      SetInputFilterData(nInputIndex, blurred);
      SetIntParam("uStep", 1);
      return DoEffect(dst_data);`),
  );
  assert.equal(passes.length, 2);
  assert.deepEqual(passes[1].inputs, [0, -1]);
  assert.equal(define(passes[0], 'uStep'), '0');
  assert.equal(define(passes[1], 'uStep'), '1');
});

test('time-dependent branches merge parameter values with ?:', () => {
  const { passes } = compile(
    running(`
      float t = float(GetCurrentTime()) / GetFrameRate();
      if (t < 1.0) SetIntParam("uStep", 1); else SetIntParam("uStep", 2);
      return DoEffect(dst_data);`),
  );
  assert.equal(passes.length, 1);
  assert.match(define(passes[0], 'uStep'), /^int\(.*\?1\.0:2\.0/);
});

test('a time-dependent early return keeps both outputs behind a selector stage', () => {
  const { passes } = compile(
    running(`
      float t = float(GetCurrentTime()) / GetFrameRate();
      if (t < 1.0) { SetIntParam("uStep", 1); return DoEffect(dst_data); }
      SetInputFilterData(nInputIndex, src_fg_data);
      DoEffect(emptyOut);
      SwapFboTexture(0);
      nInputIndex = 0;
      SetInputFilterData(nInputIndex, FilterData(GetFboTextureNum(0), nOutWidth, nOutHeight, nOutPitch));
      SetIntParam("uStep", 2);
      return DoEffect(dst_data);`),
  );
  const selector = passes.at(-1);
  assert.match(selector.body, /PREFIX\(choose\)\?INPUT1\(tc\):INPUT2\(tc\)/);
  assert.equal(selector.inputs.length, 2);
  assert.equal(passes.length, 4);
});

test('a time-dependent break inside a constant loop merges like an if', () => {
  const { passes } = compile(
    running(`
      float t = float(GetCurrentTime()) / GetFrameRate();
      int step = 0;
      for (int i = 0; i < 3; i++) { if (t < float(i)) { step = i; break; } }
      SetIntParam("uStep", step);
      return DoEffect(dst_data);`),
  );
  assert.equal(passes.length, 1);
  assert.match(define(passes[0], 'uStep'), /\?/);
});

test('stages sized from the output become scale stages', () => {
  const { passes } = compile(
    running(`
      Base_Prepare(nOutWidth / 2, nOutHeight / 2, nOutPitch / 2);
      SetInputFilterData(nInputIndex, src_fg_data);
      DoEffect(emptyOut);
      SwapFboTexture(0);
      FilterData half = FilterData(GetFboTextureNum(0), nOutWidth / 2, nOutHeight / 2, nOutPitch);
      Base_Prepare(nOutWidth, nOutHeight, nOutPitch);
      nInputIndex = 0;
      SetInputFilterData(nInputIndex, half);
      return DoEffect(dst_data);`),
  );
  assert.equal(passes[0].scale, 0.5);
  assert.equal(passes[1].scale, undefined);
});

test('host services the stages cannot reproduce are reported', () => {
  assert.equal(
    reason(() =>
      compile(running('GetHuamnSegmanetGrayResult(src_fg_data); return DoEffect(dst_data);')),
    ),
    'human-segmentation',
  );
  assert.equal(
    reason(() => compile(running('SomethingNew(1); return DoEffect(dst_data);'))),
    'unsupported:SomethingNew',
  );
  assert.equal(
    reason(() =>
      compile(running('for (int i = 0; i < GetCurrentTime(); i++) {} return DoEffect(dst_data);')),
    ),
    'time-dependent loop',
  );
});
