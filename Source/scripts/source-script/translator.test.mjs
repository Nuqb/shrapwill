// Unit tests for the host-script translator using small synthetic definitions.
//   node --test scripts/source-script/translator.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseScript } from './parser.mjs';
import { decodeScript } from './lexer.mjs';
import { binary, float, int, uniform, call, convert } from './ir.mjs';
import { evaluate } from './ir-eval.mjs';
import { emitDefines } from './glsl.mjs';
import { fitFrameTiming } from './sequence-timing.mjs';
import { fitSize } from './sizes.mjs';
import { describeDefinition } from './guid-index.mjs';
import { translateDefinition } from './translate.mjs';
import { withDesktopChannelOrder } from './channel-order.mjs';
import { runnable, runtimeCoverage } from './coverage.mjs';

const program = 'vec4 FUNCNAME(vec2 tc){return INPUT1(tc)*PREFIX(gain)+INPUT2(tc)*PREFIX(mixv);}';
function definition(directory, { guid, name, script, textures = [], params = [] }) {
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `${name}.frag`), program);
  if (script)
    fs.writeFileSync(
      path.join(directory, `${name}.effect`),
      Buffer.from(script).toString('base64'),
    );
  const config = {
    GUID: guid,
    NAME: name,
    OPENGL: `${name}.frag`,
    ...(script ? { OPENGL_EFFECT: `${name}.effect` } : {}),
    PARAMS: params,
    TEXTURES: textures,
  };
  const conf = path.join(directory, `${name}.conf`);
  fs.writeFileSync(conf, JSON.stringify(config));
  return describeDefinition(directory, conf);
}
const pngHeader = Buffer.from('89504e470d0a1a0a0000000d4948445200000004000000040806000000', 'hex');

test('parses declarations, arrays, loops and object macros', () => {
  const ast = parseScript(
    '#define N 3\nfloat f(float x){ float a[N] = {1.0,2.0,3.0}; for(int i=0;i<N;i++){x+=a[i];} return x; }',
  );
  assert.equal(ast.functions.get('f')[0].params[0].name, 'x');
  assert.equal(ast.functions.get('f')[0].body.body.length, 3);
});

test('decodes base64 scripts', () => {
  const text = 'int Running(FilterData a){return 0;}';
  assert.equal(decodeScript(Buffer.from(text).toString('base64')), text);
});

test('promotes int operands, folds constants and evaluates time expressions', () => {
  const value = binary('/', binary('*', int(3), float(0.5)), int(2));
  assert.deepEqual(value, { op: 'const', type: 'float', value: 0.75 });
  const progress = call('clamp', [
    binary('/', uniform('u_global_time'), uniform('u_total_time')),
    float(0),
    float(1),
  ]);
  assert.equal(evaluate(progress, { u_global_time: 1, u_total_time: 4 }), 0.25);
  assert.equal(convert(float(2.9), 'int').value, 2);
});

test('emits parameter defines with KeySpline helpers', () => {
  const eased = call('KeySpline', [
    { op: 'const', type: 'vec4', value: [0.2, 0, 0.8, 1] },
    uniform('u_global_time'),
  ]);
  const { defines, helpers } = emitDefines(new Map([['ease', eased]]));
  assert.match(
    defines,
    /#define param_ease shr_KeySpline\(vec4\(0\.2,0\.0,0\.8,1\.0\),u_global_time\)/,
  );
  assert.match(helpers, /float shr_KeySpline\(vec4 p,float x\)/);
});

test('fits sequence timing and stage sizes', () => {
  const t = uniform('u_global_time');
  const loop = binary('%', convert(binary('*', t, float(25)), 'int'), int(40));
  assert.deepEqual(fitFrameTiming(loop, 40), { timing: 'fps', fps: 25, loop: true });
  const resolution = (axis) => ({
    op: 'swz',
    a: uniform('originalResolution', 'vec2'),
    comps: [axis],
    type: 'float',
  });
  const half = {
    w: binary('/', convert(resolution(0), 'int'), int(2)),
    h: binary('/', convert(resolution(1), 'int'), int(2)),
  };
  assert.deepEqual(fitSize(half), { scale: 0.5 });
});

test('translates a sub-effect graph with time-dependent parameters and sequence frames', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'script-translator-'));
  try {
    const params = [
      { NAME: 'gain', TYPE: 'float', DEFAULT: 1 },
      { NAME: 'mixv', TYPE: 'float', DEFAULT: 0 },
    ];
    const blend = definition(path.join(root, 'blend'), {
      guid: 'AAAAAAAA-0000-0000-0000-000000000001',
      name: 'blend',
      params,
    });
    const frames = path.join(root, 'outer');
    fs.mkdirSync(frames, { recursive: true });
    for (let i = 0; i < 4; i++)
      fs.writeFileSync(path.join(frames, `f_${String(i).padStart(4, '0')}.png`), pngHeader);
    const script = `
int Running(FilterData src_bg_data, FilterData src_fg_data, FilterData dst_data, int w, int h, int p) {
  float t = float(GetCurrentTime()) / GetFrameRate();
  float g = 1.0;
  if (t > 1.0) { g = KeySpline(vec4(0.2,0.0,0.8,1.0), clamp(t - 1.0, 0.0, 1.0)); }
  Object vecTex = GetVecTex();
  int frame = int(t * 25.0) % GetSize(vecTex[0]);
  GLEffect e = GLEffect("AAAAAAAA-0000-0000-0000-000000000001");
  SET_PREFIX(e, "gain", g);
  SET_PREFIX(e, "mixv", 0.5);
  Running(e, FilterData(vecTex[0][frame], true, true), src_fg_data, dst_data, w / 2, h / 2, p);
  FilterData half = FilterData(GetDstFboTextureNum(e), w, h, p);
  int nInputIndex = 0;
  SetInputFilterData(nInputIndex, half);
  SetInputFilterData(nInputIndex, src_fg_data);
  SetFloatParam("gain", 1.0);
  return DoEffect(dst_data);
}`;
    const outer = definition(frames, {
      guid: 'AAAAAAAA-0000-0000-0000-000000000002',
      name: 'outer',
      script,
      params: [...params, { NAME: 'mixv', TYPE: 'float', DEFAULT: 0.25 }],
      textures: [{ FILE: 'f_[4].png', TYPE: 'image' }],
    });
    const index = new Map([
      [blend.guid, blend],
      [outer.guid, outer],
    ]);
    const result = translateDefinition(outer, { index, sceneInputs: 1, frameCount: () => 0 });
    assert.equal(result.passes.length, 2);
    assert.deepEqual(result.passes[0].inputs, [0, 2]);
    assert.equal(result.passes[0].scale, 0.5);
    assert.match(
      result.passes[0].body,
      /#define param_gain \(\(u_global_time>1\.0\)\?shr_KeySpline/,
    );
    assert.deepEqual(result.passes[1].inputs, [-1, 0]);
    assert.deepEqual(result.textures[0].timing, { timing: 'fps', fps: 25, loop: true });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('reports unknown host calls as requires-host-api', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'script-translator-'));
  try {
    const outer = definition(root, {
      guid: 'AAAAAAAA-0000-0000-0000-000000000003',
      name: 'outer',
      script:
        'int Running(FilterData a, FilterData b, FilterData d, int w, int h, int p){ SetVertexCount(4); return DoEffect(d); }',
    });
    assert.throws(
      () => translateDefinition(outer, { index: new Map(), sceneInputs: 1, frameCount: () => 0 }),
      { reason: 'requires-host-api:SetVertexCount' },
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('reproduces the desktop channel order only for shaders that depend on it', () => {
  const desktop = [
    { body: 'vec4 FUNCNAME(vec2 tc){return INPUT1(tc);}', inputs: [0] },
    { body: 'vec4 FUNCNAME(vec2 tc){return INPUT(tc)*INPUT2(tc).bgra;}', inputs: [-1, 2] },
  ];
  const { passes, adapted } = withDesktopChannelOrder(desktop);
  assert.ok(adapted);
  // Scene and texture samples swap R/B; earlier stage results already use the order.
  assert.match(passes[0].body, /#define SHR_INPUT1\(p\) \(INPUT1\(p\)\.bgra\)/);
  assert.match(passes[1].body, /#define SHR_INPUT1\(p\) \(INPUT1\(p\)\)/);
  assert.match(passes[1].body, /#define SHR_INPUT2\(p\) \(INPUT2\(p\)\.bgra\)/);
  assert.match(passes[1].body, /return SHR_INPUT1\(tc\)\*SHR_INPUT2\(tc\)\.bgra;/);
  assert.match(passes[1].body, /return shr_desktop_order\(tc\)\.bgra;/);
  const portable = [
    {
      body: '#ifndef GL_ES\nc = c.bgra;\n#endif\nvec4 FUNCNAME(vec2 tc){return INPUT1(tc);}',
      inputs: [0],
    },
  ];
  assert.equal(withDesktopChannelOrder(portable).adapted, false);
  const commented = [
    { body: '// c.bgra\nvec4 FUNCNAME(vec2 tc){return INPUT1(tc);}', inputs: [0] },
  ];
  assert.equal(withDesktopChannelOrder(commented).adapted, false);
});

test('reports runtime coverage against the implemented host features', () => {
  const rows = [
    { status: 'translated', needs: [] },
    { status: 'translated', needs: ['texture-timing:fps', 'analysis:source-person'] },
    { status: 'translated', needs: ['texture-timing:unknown-feature'] },
    { status: 'requires-host-api:FloatPtr' },
  ];
  assert.deepEqual(runtimeCoverage(rows), {
    translated: 3,
    runnable: 2,
    missingFeatures: { 'texture-timing:unknown-feature': 1 },
  });
  assert.ok(runnable({ requires: ['texture-timing:expression'] }));
  assert.ok(!runnable({ requires: ['texture-timing:unknown-feature'] }));
});
