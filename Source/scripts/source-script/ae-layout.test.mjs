// Unit tests for After Effects layout clip motions (GetFolderPath, per-aspect layout
// files and the AE Bodymovin Json Node kernel) using small synthetic packs.
//   node --test scripts/source-script/ae-layout.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { binary, float, uniform } from './ir.mjs';
import { evaluate } from './ir-eval.mjs';
import { describeDefinition } from './guid-index.mjs';
import { translateDefinition } from './translate.mjs';
import { masks, property, transform } from './ae-layout.mjs';
import { merge, stringCases } from './values.mjs';

const frame = uniform('u_global_time');
const at = (node, f) => evaluate(node, { u_global_time: f });

test('evaluates eased, held and spatial keyframes per composition frame', () => {
  const opacity = {
    a: 1,
    k: [
      { t: 10, s: [0], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } },
      { t: 20, s: [100], h: 1 },
      { t: 30, s: [50] },
    ],
  };
  const value = property(opacity, frame, 1);
  assert.equal(at(value, 0), 0);
  assert.ok(Math.abs(at(value, 15) - 50) < 1e-6, 'linear easing halfway');
  assert.equal(at(value, 25), 100, 'hold keeps the value');
  assert.equal(at(value, 40), 50);
  const curved = {
    a: 1,
    k: [
      { t: 0, s: [0, 0, 0], to: [0, 0, 30], ti: [0, 0, 0], i: { x: 1, y: 1 }, o: { x: 0, y: 0 } },
      { t: 10, s: [0, 0, 0] },
    ],
  };
  const z = at(property(curved, frame, 3), 5)[2];
  assert.ok(Math.abs(z - 11.25) < 1e-6, `spatial tangent bends the path (${z})`);
});

test('reads 2D and 3D transforms and closed masks', () => {
  const layer = {
    ddd: 1,
    ks: { o: { a: 0, k: 50 }, ry: { a: 0, k: 30 }, s: { a: 0, k: [50, 50, 100] } },
    masksProperties: [
      {
        mode: 'a',
        inv: false,
        pt: {
          a: 0,
          k: {
            v: [
              [0, 0],
              [10, 0],
              [10, 10],
              [0, 10],
            ],
            i: [],
            o: [],
            c: true,
          },
        },
        o: { a: 0, k: 100 },
      },
    ],
  };
  const parts = transform(layer, frame);
  assert.equal(at(parts.opacity, 0), 0.5);
  assert.deepEqual(at(parts.rotation, 0), [0, 30, 0]);
  assert.deepEqual(at(parts.scale, 0), [50, 50, 100]);
  assert.equal(masks(layer)[0].points.length, 4);
  assert.throws(() => transform({ ks: { r: { a: 0, k: 0, x: 'time' } } }, frame), {
    reason: 'unsupported-script:layout-expression',
  });
});

test('keeps text chosen under run-time conditions as ordered cases', () => {
  const wide = binary('>', frame, float(1));
  const chosen = merge(wide, { kind: 'string', v: 'a.json' }, { kind: 'string', v: 'b.json' });
  assert.equal(chosen.kind, 'strings');
  assert.deepEqual(
    stringCases(chosen).map(([, text]) => text),
    ['a.json', 'b.json'],
  );
});

const layout = (w, h, extra = []) => ({
  v: '5.8.1',
  fr: 25,
  ip: 0,
  op: 50,
  w,
  h,
  assets: [{ id: 'image_0', w, h, u: 'images/', p: 'img_0.jpg', e: 0 }],
  layers: [
    ...extra,
    {
      ddd: 1,
      ty: 2,
      refId: 'image_0',
      ks: {
        o: { a: 0, k: 100 },
        ry: {
          a: 1,
          k: [
            { t: 0, s: [90], i: { x: [0.2], y: [1] }, o: { x: [0.8], y: [0] } },
            { t: 25, s: [0] },
          ],
        },
        p: { a: 0, k: [w / 2, h / 2, 0] },
        a: { a: 0, k: [w / 2, h / 2, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ip: 0,
      op: 50,
      st: 0,
      bm: 0,
    },
  ],
});

test('draws the per-aspect layout chosen through GetFolderPath with the clip as placeholder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-layout-'));
  try {
    const solid = { ty: 1, sc: '#ffffff', sw: 1920, sh: 1080, ks: {}, ip: 0, op: 10, st: 0, bm: 2 };
    for (const [name, w, h, extra] of [
      ['16x9', 1920, 1080, [solid]],
      ['9x16', 1080, 1920, []],
    ]) {
      fs.mkdirSync(path.join(root, 'Look', name), { recursive: true });
      fs.writeFileSync(
        path.join(root, 'Look', name, `data${name}.json`),
        `﻿${JSON.stringify(layout(w, h, extra))}`,
      );
    }
    const script = `
int Running(FilterData src_bg_data, FilterData src_fg_data, FilterData dst_data, int nOutWidth, int nOutHeight, int nOutPitch) {
  string wide = GetFolderPath() + "/Look/16x9/data16x9.json";
  string tall = GetFolderPath() + "/Look/9x16/data9x16.json";
  string chosen;
  float aspect = (nOutHeight == 0) ? 0.0 : float(nOutWidth) / float(nOutHeight);
  if (aspect >= 1.0) { chosen = wide; } else { chosen = tall; }
  GLEffect e = GLEffect("7D320877-91E0-4B26-8C3F-15C177DC77DF");
  SET_PREFIX(e, "JsonPath", chosen);
  SET_PREFIX(e, "FilterPath", GetFolderPath());
  return Running(e, src_bg_data, src_fg_data, dst_data, nOutWidth, nOutHeight, nOutPitch);
}`;
    fs.writeFileSync(path.join(root, 'look.frag'), 'vec4 FUNCNAME(vec2 tc){return INPUT1(tc);}');
    fs.writeFileSync(path.join(root, 'look.effect'), Buffer.from(script).toString('base64'));
    const conf = path.join(root, 'look.conf');
    fs.writeFileSync(
      conf,
      JSON.stringify({
        GUID: 'AAAAAAAA-0000-0000-0000-0000000000AE',
        NAME: 'look',
        OPENGL: 'look.frag',
        OPENGL_EFFECT: 'look.effect',
        PARAMS: [{ NAME: 'AEJsonPath', TYPE: 'string', DEFAULT: 'Look' }],
      }),
    );
    const definition = describeDefinition(root, conf);
    const result = translateDefinition(definition, {
      index: new Map(),
      sceneInputs: 1,
      frameCount: () => 0,
    });
    assert.equal(result.textures.length, 0);
    const select = result.passes.at(-1);
    const wide = result.passes.find((pass) => pass.body.includes('(1.0-tc.y)*1080.0'));
    const tall = result.passes.find((pass) => pass.body.includes('(1.0-tc.y)*1920.0'));
    assert.equal(result.passes.length, 3);
    assert.deepEqual(wide.inputs, [0]);
    assert.match(wide.body, /shr_toLayer/);
    assert.match(wide.body, /acc=s\+d-s\*d/, 'screen blend for the solid');
    assert.match(wide.body, /vec3\(1920\.0,1080\.0,2666\.6/, '3D layers use the default camera');
    assert.match(tall.body, /vec3\(1080\.0,1920\.0,1500\.0\)/);
    assert.deepEqual([...select.inputs].sort(), [-1, -2]);
    assert.match(select.body, /originalResolution/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
