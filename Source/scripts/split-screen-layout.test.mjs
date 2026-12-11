import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutMasks, parseLayoutXml, simplifyKeys, valueAt } from './split-screen-layout.mjs';

const still = (k) => ({ a: 0, k });
const transform = (p, extra = {}) => ({
  o: still(100),
  r: still(0),
  p: still(p),
  a: still([0, 0, 0]),
  s: still([100, 100, 100]),
  ...extra,
});
const rectangle = (w, h) => ({
  c: true,
  v: [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ],
  i: Array(4).fill([0, 0]),
  o: Array(4).fill([0, 0]),
});
const groupTransform = {
  ty: 'tr',
  p: still([0, 0]),
  a: still([0, 0]),
  s: still([100, 100]),
  r: still(0),
  o: still(100),
};
const maskLayer = (ind, name, ks) => ({
  ind,
  ty: 4,
  nm: name,
  ip: 0,
  op: 100,
  st: 0,
  ks,
  shapes: [
    {
      ty: 'gr',
      it: [
        { ty: 'sh', ks: still(rectangle(100, 100)) },
        { ty: 'fl', o: still(100) },
        groupTransform,
      ],
    },
  ],
});

test('reads layout timing, schema and overlay from data.xml', () => {
  const xml = `<TimeLine><Properties>
    <Property value="[25, 1]: 25.0000000 " type="NLERational" key="Render.Framerate"/>
    <Property key="Render.RangeFrameNumber" type="NLERange" value="Start:0, End:124"/>
    <Property value="%TemplatePath%/lottie.json" type="std::wstring" key="Schema.File"/>
    <Property key="Absolute.FilePath" type="std::wstring" value="%TemplatePath%/Frame 01.webm"/>
  </Properties></TimeLine>`;
  assert.deepEqual(parseLayoutXml(xml), {
    fps: 25,
    frames: 125,
    duration: 5,
    schema: 'lottie.json',
    overlay: 'Frame 01.webm',
  });
});

test('eases keyframes and holds outside them', () => {
  const prop = {
    a: 1,
    k: [
      { t: 0, s: [0], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } },
      { t: 10, s: [100] },
    ],
  };
  assert.equal(valueAt(prop, -5)[0], 0);
  assert.ok(Math.abs(valueAt(prop, 5)[0] - 50) < 0.5);
  assert.equal(valueAt(prop, 20)[0], 100);
});

test('converts static cells to one key in frame coordinates', () => {
  const lottie = {
    w: 200,
    h: 100,
    fr: 25,
    ip: 0,
    op: 1,
    layers: [
      maskLayer(1, 'Mask_01', transform([50, 50, 0])),
      maskLayer(2, 'Mask_02', transform([150, 50, 0])),
    ],
  };
  const { cells, strokes } = layoutMasks(lottie, { fps: 25, frames: 125 });
  assert.equal(strokes, null);
  assert.deepEqual(
    cells.map((c) => c.index),
    [1, 2],
  );
  assert.equal(cells[0].keys.length, 1);
  const xs = cells[1].keys[0].paths[0].map(([x]) => x);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [0.5, 1]);
});

test('samples animated cells and drops keys linear interpolation reproduces', () => {
  const slide = {
    a: 1,
    k: [
      { t: 0, s: [250, 50, 0] },
      { t: 10, s: [150, 50, 0] },
    ],
  };
  const lottie = {
    w: 200,
    h: 100,
    fr: 25,
    ip: 0,
    op: 20,
    layers: [maskLayer(1, 'Mask_01', transform(null, { p: slide }))],
  };
  const keys = layoutMasks(lottie, { fps: 25, frames: 20 }).cells[0].keys;
  // Linear motion from frame 0 to 10, then still: three keys remain.
  assert.deepEqual(
    keys.map((k) => k.at),
    [0, 0.4, 0.76],
  );
  assert.equal(keys[1].paths[0][0][0], 0.5);
});

test('turns trimmed divider strokes into polygons', () => {
  const stroke = {
    ind: 1,
    ty: 4,
    nm: 'Stroke_01',
    ip: 0,
    op: 1,
    st: 0,
    ks: transform([0, 0, 0]),
    shapes: [
      {
        ty: 'gr',
        it: [
          {
            ty: 'sh',
            ks: still({
              c: false,
              v: [
                [100, 0],
                [100, 100],
              ],
              i: [
                [0, 0],
                [0, 0],
              ],
              o: [
                [0, 0],
                [0, 0],
              ],
            }),
          },
          { ty: 'st', w: still(10), o: still(100) },
          { ty: 'tm', s: still(0), e: still(50), o: still(0) },
          groupTransform,
        ],
      },
    ],
  };
  const { strokes } = layoutMasks(
    { w: 200, h: 100, fr: 25, ip: 0, op: 1, layers: [stroke] },
    { fps: 25, frames: 1 },
  );
  const [quad] = strokes[0].paths;
  const ys = quad.map(([, y]) => y);
  const xs = quad.map(([x]) => x);
  assert.deepEqual([Math.min(...ys), Math.max(...ys)], [0, 0.5]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [0.475, 0.525]);
});

test('simplifies identical keys to a single key', () => {
  const key = (at) => ({
    at,
    opacity: 1,
    paths: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
    ],
  });
  assert.equal(simplifyKeys([key(0), key(1), key(2)]).length, 1);
});
