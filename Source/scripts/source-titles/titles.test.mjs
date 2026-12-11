import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { convertKeyframes } from './keyframes.mjs';
import { parseJsonTitle } from './json-title.mjs';
import { parseXmlTitle } from './xml-title.mjs';
import { captionString } from './xml-text.mjs';
import { convertDesign } from './template.mjs';
import { templateError } from './validate.mjs';
import { mapCategory } from './categories.mjs';
import { execFileSync } from 'node:child_process';
import { mediaTools, pixelStats } from './media.mjs';
import { resolveMedia } from './pack-media.mjs';
import { runKind } from './run.mjs';
import { normalizedFontName, resolveFont } from './fonts.mjs';
import { sampleStrata } from './sample.mjs';
import { rgbColor, shadowOffset } from './units.mjs';
import { textAnimationDesign } from './text-animations.mjs';
import { upsertFonts, upsertTitles } from './manifest.mjs';
import { writeBlob, readManifest } from '../source-pack/index.mjs';
import { parseFont } from './font-file.mjs';

const ticks = (seconds) => seconds * 1e7;
const curve = (sets) => JSON.stringify({ keyframeSets: sets });
const param = (name, value) => ({ name, fxParam: { unValue: value } });

function jsonDesign({ clips, duration = 5 }) {
  const timeline = {
    resolutionWidth: 1920,
    resolutionHeight: 1080,
    frameRate: { num: 25, den: 1 },
    trackInfos: clips.map((clip) => ({ clipList: [clip] })),
  };
  return JSON.stringify({
    tlBegin: 0,
    tlEnd: ticks(duration),
    subTimeline: { timelineInfos: [timeline] },
  });
}

function textClip(overrides = {}) {
  const script = {
    TextData: [
      {
        CharData: 'Hello',
        Basic: {
          FontName: 'Test Sans',
          FontSize: 100,
          TextColor: [{ Color: 0xff8800 }],
          TextAlpha: 255,
          Enable: 1,
        },
        Border: { Enable: 1, Size: 4, Color: 0, Alpha: 255 },
        Shadow: { Enable: 0 },
      },
    ],
    Layout: { TextAlign: 'center', CharSpace: 0, LineSpace: 0 },
  };
  const transform = {
    id: 'video/effect/transform',
    paramList: [
      param('Position_x', 0.25),
      param('Position_y', 0.75),
      param('Scale_x', 50),
      param('Scale_y', 50),
      param('Rotation', -10),
    ],
  };
  return {
    type: 4,
    tlBegin: ticks(0.5),
    tlEnd: ticks(4.5),
    scriptBuf: JSON.stringify(script),
    pipBuf: JSON.stringify({ Opacity: 100, BlendMode: 0 }),
    effectChainList: [{ effectList: [transform] }],
    ...overrides,
  };
}

/** A font stand-in: every character advances half an em. */
const halfEm = {
  family: 'Test Sans',
  style: 'Bold',
  weight: 700,
  italic: false,
  file: 'test.ttf',
  advance: () => 0.5,
};
const fonts = new Map([['testsans', halfEm]]);
const convert = (design, media = new Map()) =>
  convertDesign(design, { packFonts: fonts, systemFonts: new Map(), media });

test('keyframes map linear, hold and cubic codes and drop one-hour timeline offsets', () => {
  const sets = [
    { _time: 3600, _value: 0, Interpolation: 7, _rightDerivative: 2 },
    { _time: 3601, _value: 10, Interpolation: 6, _leftDerivative: 4 },
    { _time: 3602, _value: 20, Interpolation: 1 },
  ];
  const keys = convertKeyframes(sets, { offset: 1, map: (v) => v / 10, slope: 0.1 });
  assert.deepEqual(
    keys.map((k) => [k.time, k.value, k.interpolation]),
    [
      [1, 0, 'bezier'],
      [2, 1, 'hold'],
      [3, 2, 'linear'],
    ],
  );
  assert.equal(keys[0].outSlope, 0.2);
  const flat = [
    { _time: 0, _value: 5, Interpolation: 1 },
    { _time: 1, _value: 5, Interpolation: 1 },
  ];
  assert.deepEqual(convertKeyframes(flat, {}), []);
});

test('JSON designs keep layer timing, box placement, effects and animations', () => {
  const effect = { id: 'ABCD-EF', display: 'Glow', paramList: [param('amount', 3)] };
  const clip = textClip({
    inAnimation: { type: 5, stringParam: 'MG_2d_09', name: 'Appear', duration: ticks(1) },
  });
  clip.effectChainList.push({ effectList: [effect] });
  const design = parseJsonTitle(
    jsonDesign({ clips: [clip, { type: 8, tlBegin: 0, tlEnd: ticks(5) }] }),
  );
  const [text, frame] = design.layers;
  assert.equal(design.duration, 5);
  assert.deepEqual(
    [text.start, text.end, text.x, text.y, text.scaleX, text.rotation],
    [0.5, 4.5, 0.25, 0.75, 0.5, -10],
  );
  assert.equal(text.animations.in.id, 'MG_2d_09');
  assert.equal(text.animations.in.duration, 1);
  assert.deepEqual(text.effects, [{ id: 'ABCD-EF', name: 'Glow', params: { amount: 3 } }]);
  assert.equal(frame.kind, 'effect');
});

test('text is sized so its widest line spans the stored box', () => {
  const design = parseJsonTitle(jsonDesign({ clips: [textClip()] }));
  const { template, support } = convert(design);
  const [layer] = template.layers;
  // "Hello" is 2.5 em wide; the box is half of 1920 pixels.
  assert.equal(layer.runs[0].fontSize, 384);
  assert.equal(layer.runs[0].fontFamily, 'Test Sans');
  assert.equal(layer.runs[0].fontWeight, 700);
  assert.equal(layer.runs[0].color, '#ff8800');
  assert.equal(layer.runs[0].border.width, round((4 * 3.84) / 2));
  assert.equal(layer.slot, 'text-1');
  assert.equal(template.slots[0].text, 'Hello');
  assert.equal(layer.transform.rotation, -10);
  assert.equal(support.status, 'ready');
  assert.equal(templateError(template), undefined);
});
const round = (value) => Number(value.toFixed(4));

test('unknown animations and effects make a design partial; missing media makes it unsupported', () => {
  const clip = textClip({
    inAnimation: { type: 4, stringParam: 'GUID-ERASE', name: 'Erase', duration: ticks(0.5) },
  });
  clip.effectChainList.push({ effectList: [{ id: 'FX-1', display: 'Glitch', paramList: [] }] });
  const partial = convert(parseJsonTitle(jsonDesign({ clips: [clip] })));
  assert.equal(partial.support.status, 'partial');
  assert.deepEqual(partial.support.unsupportedAnimations, ['Erase']);
  assert.deepEqual(partial.support.ignoredEffects, ['FX-1']);
  assert.equal(partial.template.layers[0].inAnim.id, 'GUID-ERASE');
  const media = { type: 1, tlBegin: 0, tlEnd: ticks(5), filename: 'pack/Data/a.mp4' };
  const design = parseJsonTitle(jsonDesign({ clips: [media, textClip()] }));
  const missing = convert(design, new Map([[design.layers[0], { error: 'missing media a.mp4' }]]));
  assert.equal(missing.support.status, 'unsupported');
  assert.deepEqual(missing.support.reasons, ['missing media a.mp4']);
});

test('media layers keep their matte, size and canvas-relative scale', () => {
  const media = {
    type: 1,
    tlBegin: 0,
    tlEnd: ticks(5),
    filename: 'p/Data/a.mp4',
    alphaFilename: 'p/Data/a_L0.mp4',
    inPoint: ticks(1),
  };
  media.effectChainList = [
    {
      effectList: [
        { id: 'video/effect/transform', paramList: [param('Scale_x', 80), param('Scale_y', 80)] },
      ],
    },
  ];
  const design = parseJsonTitle(jsonDesign({ clips: [media] }));
  const blob = (n) => ({ sha256: n.repeat(64), ext: 'mp4' });
  const resolved = {
    video: blob('a'),
    alpha: blob('b'),
    width: 1280,
    height: 720,
    duration: 5,
    issues: ['media issue'],
  };
  const { template, support } = convert(design, new Map([[design.layers[0], resolved]]));
  const [layer] = template.layers;
  assert.deepEqual(
    [layer.kind, layer.alpha.sha256[0], layer.width, layer.sourceIn],
    ['media', 'b', 1280, 1],
  );
  assert.equal(layer.transform.scaleX, 0.8);
  assert.deepEqual(support.reasons, ['media issue']);
});

test('fades become opacity keyframes instead of unsupported animations', () => {
  const fade = {
    type: 4,
    stringParam: '0CAA397E-6EB2-4e51-9DF7-B7DDB338EB22',
    name: 'Fade1',
    inRatio: 0.25,
    outRatio: 0.25,
  };
  const design = parseJsonTitle(jsonDesign({ clips: [textClip({ animation: fade })] }));
  const { template, support } = convert(design);
  const opacity = template.layers[0].keyframes.opacity;
  assert.deepEqual(
    opacity.map((k) => [k.time, k.value]),
    [
      [0.5, 0],
      [1.5, 1],
      [3.5, 1],
      [4.5, 0],
    ],
  );
  assert.equal(support.status, 'ready');
});

test('XML captions decode hex text, placement, inline fades and media pairs', () => {
  const hex = (text) =>
    [...text].map((c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('');
  const caption = `<NLETitleArray><NLETitleItem><TextNode><TextParam><TextData Align="1"><CharData Title="${hex('Hi\n')}" RowSpace="2" LineSpace="0"><Font Size="50" Bold="1" FontName="${hex('Test Sans')}"/><Face Enable="1" Alpha="255" Color1="16711680"/><Border Enable="0" Size="3"/><Shadow Enable="1" Color="0" Alpha="128" BlurRadius="4" Distance="2" Direction="3"/></CharData></TextData></TextParam></TextNode></NLETitleItem></NLETitleArray>`;
  const escape = (text) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const property = (key, value) =>
    `<Property key="${key}" type="x" value="${escape(String(value))}"/>`;
  const timeline = (props) => `<TimeLine><Properties>${props.join('')}</Properties></TimeLine>`;
  const xml = `<?xml version="1.0"?><TimeLine><Properties>${property('REFCLSID', '{8F6EF468-2F80-A782-B74B-DB21422F6BC5}')}${property('Render.Framerate', '[25, 1]: 25.0')}${property('Render.RangeFrameNumber', 'Start:0, End:99')}</Properties>
    ${timeline([property('REFCLSID', '{FC850F8E-F304-4E87-A00C-9A43291D317F}'), property('Absolute.FilePath', '%TemplatePath%/clip_L0.mp4'), property('kAlphaVideo_FullHDDataFilepath', '%TemplatePath%/clip.mp4'), property('Render.RangeFrameNumber', 'Start:0, End:99')])}
    ${timeline([property('REFCLSID', '{4E03287E-3F81-43F0-9548-9E42627C9FC1}'), property('Render.RangeFrameNumber', 'Start:25, End:74'), property('Transform.CenterPoint', 'x:0.4, y:0.3'), property('Transform.ResizeScale', 'Width:0.5, cy:0.2'), property('Animation.Type', 3), property('Animation.InRatio', 0.2), property('Animation.StringParam', '<AnimationParam><AnimationConfig AnimationType="0" Property="0"/></AnimationParam>'), property('Text.Section.CaptionData', caption)])}
  </TimeLine>`;
  const design = parseXmlTitle(xml);
  assert.equal(design.duration, 4);
  const [media, text] = design.layers;
  assert.deepEqual(media.media.candidates, ['clip.mp4', 'clip_L0.mp4']);
  assert.deepEqual([text.start, text.end, text.x, text.y, text.scaleX], [1, 3, 0.4, 0.3, 0.5]);
  assert.equal(text.text.runs[0].text, 'Hi\n');
  assert.equal(text.text.runs[0].font, 'Test Sans');
  assert.equal(text.animations.loop.fade, true);
  assert.equal(captionString('Plain words'), 'Plain words');
  design.layers.shift();
  const { template, support } = convert(design);
  const [layer] = template.layers;
  assert.equal(layer.runs[0].text, 'Hi');
  assert.equal(layer.runs[0].color, '#ff0000');
  assert.deepEqual([layer.runs[0].shadow.dx > 0, layer.runs[0].shadow.dy > 0], [true, true]);
  assert.ok(layer.transform.y < 0.3, 'a trailing blank line moves the visible text up');
  assert.equal(layer.keyframes.opacity[0].value, 0);
  assert.equal(support.status, 'ready');
});

test('multi-line padding spaces do not shrink the measured text', () => {
  const clip = textClip();
  const script = JSON.parse(clip.scriptBuf);
  script.TextData[0].CharData = 'Hello          \n          Hello    ';
  const design = parseJsonTitle(
    jsonDesign({ clips: [{ ...clip, scriptBuf: JSON.stringify(script) }] }),
  );
  const [layer] = convert(design).template.layers;
  assert.equal(layer.runs[0].text, 'Hello\nHello');
  script.TextData[0].CharData = 'Hello\nHello';
  const plain = parseJsonTitle(
    jsonDesign({ clips: [{ ...clip, scriptBuf: JSON.stringify(script) }] }),
  );
  assert.equal(layer.runs[0].fontSize, convert(plain).template.layers[0].runs[0].fontSize);
});

test('vector animation layers and unreadable fonts are reported', () => {
  const xml = `<TimeLine><Properties><Property key="Render.RangeFrameNumber" value="Start:0, End:49"/></Properties><TimeLine><Properties><Property key="REFCLSID" value="{79611D62-6E52-4062-B6F5-15B06C6D3881}"/></Properties></TimeLine></TimeLine>`;
  assert.equal(convert(parseXmlTitle(xml)).support.status, 'unsupported');
  const clip = textClip();
  const script = JSON.parse(clip.scriptBuf);
  script.TextData[0].Basic.FontName = 'Nowhere Font';
  const design = parseJsonTitle(
    jsonDesign({ clips: [{ ...clip, scriptBuf: JSON.stringify(script) }] }),
  );
  assert.deepEqual(convert(design).support.reasons, ['font unavailable: Nowhere Font']);
});

test('text animation presets become editable one-line designs', () => {
  const animator = textAnimationDesign(
    JSON.stringify({ animation: { type: 5, stringParam: 'MG_2d_09', name: 'Appear' } }),
    '27_text_in_Appear',
  );
  const { template, support } = convert(animator.design);
  assert.equal(template.layers[0].inAnim.id, 'MG_2d_09');
  assert.equal(support.status, 'partial'); // Segoe UI is not one of the stand-in fonts here.
  const motion = {
    id: 'video/effect/motion',
    paramMapList: [
      {
        name: 'Scale_x',
        keyFrame: {
          parameter: curve([
            { _time: 0, _value: 60, Interpolation: 1 },
            { _time: 1, _value: 100, Interpolation: 1 },
          ]),
        },
      },
    ],
  };
  const moving = textAnimationDesign(
    JSON.stringify({ outPoint: ticks(2), effectChain: { effectList: [motion] } }),
    'x',
  );
  assert.deepEqual(
    convert(moving.design).template.layers[0].keyframes.scaleX.map((k) => k.value),
    [0.6, 1],
  );
  assert.match(
    textAnimationDesign(
      JSON.stringify({ animation: { type: 4, stringParam: 'G', name: 'Erase' } }),
      'x',
    ).reason,
    /Erase/,
  );
});

test('categories map by id, then name, preferring specific shelves', () => {
  assert.deepEqual(mapCategory([{ id: 117264, name: '3D Titles' }]), {
    id: '117264',
    path: ['Title Effects', '3D Titles'],
  });
  assert.equal(
    mapCategory([
      { id: 1, name: 'Trending' },
      { id: 2, name: 'Lower Thirds' },
    ]).id,
    '55524',
  );
  assert.equal(mapCategory([{ id: 3, name: 'All' }]), undefined);
});

test('matte detection separates neutral or green pixels from color', () => {
  const pixels = (rgb, count) => Buffer.from(Array.from({ length: count }, () => rgb).flat());
  assert.equal(pixelStats(pixels([0, 255, 0], 10)).green, 1);
  assert.equal(pixelStats(pixels([200, 200, 200], 10)).gray, 1);
  const color = pixelStats(pixels([220, 120, 30], 10));
  assert.equal(color.gray + color.green, 0);
});

test('colors, shadows and samples are deterministic', () => {
  assert.equal(rgbColor(0xffba17), '#ffba17');
  const { dx, dy } = shadowOffset(3, Math.SQRT2);
  assert.deepEqual([Math.round(dx), Math.round(dy)], [1, 1]);
  const rows = ['a', 'b', 'c', 'd'].map((pack, i) => ({
    pack,
    template: { layers: [{ kind: i % 2 ? 'media' : 'text' }] },
  }));
  const sample = sampleStrata(rows, 2, () => 'json');
  assert.equal(new Set(sample.map((row) => row.template.layers[0].kind)).size, 2);
  assert.deepEqual(
    sampleStrata(rows, 2, () => 'json'),
    sample,
  );
});

test('manifests merge by id and source, and fonts by content hash', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'titles-pack-'));
  try {
    const cover = await writeBlob(Buffer.from('png'), 'png', { root });
    const entry = (id, source) => ({
      id,
      name: id,
      source,
      cover,
      support: { status: 'unsupported', reasons: ['x'] },
    });
    upsertTitles([entry('a', 'title/A'), entry('b', 'title/B')], { root });
    upsertTitles([entry('a2', 'title/A')], { root });
    assert.deepEqual(
      readManifest('titles', { root }).entries.map((e) => e.id),
      ['a2', 'b'],
    );
    const font = await writeBlob(Buffer.from('font'), 'ttf', { root });
    upsertFonts([{ family: 'F', style: 'Regular', weight: 400, ...font }], { root });
    upsertFonts([{ family: 'F', style: 'Regular', weight: 400, ...font }], { root });
    const fontsFile = JSON.parse(fs.readFileSync(path.join(root, 'manifests/fonts.json'), 'utf8'));
    assert.equal(fontsFile.length, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('hollow text keeps its border and drops its face', () => {
  const clip = textClip();
  const script = JSON.parse(clip.scriptBuf);
  script.TextData[0].Basic.Enable = 0;
  const design = parseJsonTitle(
    jsonDesign({ clips: [{ ...clip, scriptBuf: JSON.stringify(script) }] }),
  );
  const { template, support } = convert(design);
  const [run] = template.layers[0].runs;
  assert.deepEqual([run.opacity, run.fillOpacity, run.border.width > 0], [1, 0, true]);
  assert.equal(support.status, 'ready');
  assert.equal(templateError(template), undefined);
  assert.equal(
    templateError({
      ...template,
      layers: [{ ...template.layers[0], runs: [{ ...run, fillOpacity: 2 }] }],
    }),
    'invalid text run',
  );
  // A filled run writes no face opacity.
  assert.equal(
    convert(parseJsonTitle(jsonDesign({ clips: [textClip()] }))).template.layers[0].runs[0]
      .fillOpacity,
    undefined,
  );
});

test('extra text copies are drawn behind the text with their own paint and offset', () => {
  const clip = textClip();
  const script = JSON.parse(clip.scriptBuf);
  const copy = (overrides) => ({
    Basic: { Enable: 0, FontSize: 68, TextAlpha: 255, TextColor: [{ Color: 0xffffff }] },
    Border: { Enable: 0 },
    Shadow: { Enable: 0 },
    Offset: { x: 0, y: 0 },
    ...overrides,
  });
  script.ExternAttr = [
    // A blurred outline glow directly behind the text.
    copy({ Border: { Enable: 1, Size: 10, BlurRadius: 10, Color: 0x32bddc, Alpha: 255 } }),
    // A translucent dark face moved down and right.
    copy({
      Basic: { Enable: 1, FontSize: 68, TextAlpha: 102, TextColor: [{ Color: 0 }] },
      Offset: { x: 4, y: 8 },
    }),
    // Draws nothing, so it is dropped.
    copy({}),
  ];
  const design = parseJsonTitle(
    jsonDesign({ clips: [{ ...clip, scriptBuf: JSON.stringify(script) }] }),
  );
  const { template, support } = convert(design);
  assert.equal(support.status, 'ready', support.reasons.join());
  assert.equal(templateError(template), undefined);
  const [back, glow, text] = template.layers;
  assert.equal(template.layers.length, 3);
  // Copies share the text, timing and editable slot of the layer they belong to.
  for (const layer of [back, glow]) {
    assert.equal(layer.slot, text.slot);
    assert.deepEqual([layer.start, layer.end], [text.start, text.end]);
    assert.equal(layer.runs[0].text, text.runs[0].text);
    assert.equal(layer.runs[0].fontSize, text.runs[0].fontSize);
  }
  // The outline copy is hollow and keeps its blur; the main text keeps its own border.
  assert.deepEqual([glow.runs[0].fillOpacity, glow.runs[0].border.color], [0, '#32bddc']);
  assert.ok(glow.runs[0].border.blur > 0 && glow.runs[0].border.width > text.runs[0].border.width);
  assert.equal(text.runs[0].border.color, '#000000');
  // The face copy is translucent without dimming the rest of the run, and moved down-right.
  assert.deepEqual([back.runs[0].color, back.runs[0].opacity], ['#000000', 1]);
  assert.equal(back.runs[0].fillOpacity, 0.4);
  assert.equal(back.runs[0].border, undefined);
  assert.ok(back.transform.x > text.transform.x && back.transform.y > text.transform.y);
});

test('drawn whole-text and character animations are supported', () => {
  for (const [stringParam, type] of [
    ['667A322D-7351-44fd-AACC-17B0F766DA5F', 4],
    ['8c3b822d-8c59-4a7b-af96-56e280cfb7c0', 2],
    ['MG_2d_23', 5],
    ['Char_Cursor_02', 5],
  ]) {
    const clip = textClip({
      inAnimation: { type, stringParam, name: 'Named', duration: ticks(0.5) },
    });
    const { template, support } = convert(parseJsonTitle(jsonDesign({ clips: [clip] })));
    assert.equal(template.layers[0].inAnim.id, stringParam);
    assert.deepEqual(support.unsupportedAnimations, [], stringParam);
  }
});

test('clip-level animations become intro and outro shares of the layer', () => {
  const escape = (text) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const property = (key, value) => `<Property key="${key}" value="${escape(String(value))}"/>`;
  const caption = `<NLETitleArray><NLETitleItem><TextNode><TextParam><TextData Align="1"><CharData Title="Hi"><Font Size="50" FontName="Test Sans"/><Face Enable="1" Alpha="255" Color1="16711680"/></CharData></TextData></TextParam></TextNode></NLETitleItem></NLETitleArray>`;
  const layer = (name, stringParam) =>
    `<TimeLine><Properties>${[
      property('REFCLSID', '{4E03287E-3F81-43F0-9548-9E42627C9FC1}'),
      property('Render.RangeFrameNumber', 'Start:0, End:99'),
      property('Animation.Type', 3),
      property('Animation.Name', name),
      property('Animation.StringParam', stringParam),
      property('Animation.InRatio', 0.25),
      property('Animation.OutRatio', 0.1),
      property('Text.Section.CaptionData', caption),
    ].join('')}</Properties></TimeLine>`;
  const xml = (name, stringParam) =>
    `<TimeLine><Properties>${property('REFCLSID', '{8F6EF468-2F80-A782-B74B-DB21422F6BC5}')}${property('Render.Framerate', '[25, 1]: 25.0')}${property('Render.RangeFrameNumber', 'Start:0, End:99')}</Properties>${layer(name, stringParam)}</TimeLine>`;
  const typed = convert(
    parseXmlTitle(xml('Type Writer', '%CaptionResourcePath%/Base/Type Writer.xml')),
  );
  const [text] = typed.template.layers;
  assert.deepEqual(text.inAnim, { id: 'Type Writer', duration: 1 });
  assert.deepEqual(text.outAnim, { id: 'Type Writer', duration: 0.4 });
  assert.equal(typed.support.status, 'ready');
  const random = convert(parseXmlTitle(xml('Random 2', '%CaptionResourcePath%/Base/Random 2.xml')));
  assert.equal(random.template.layers[0].inAnim.id, 'Random 2');
  const other = convert(
    parseXmlTitle(xml('Evaporate', '%CaptionResourcePath%/Base/Evaporate.xml')),
  );
  assert.equal(other.template.layers[0].inAnim, undefined);
  assert.deepEqual(other.support.unsupportedAnimations, ['Evaporate']);
});

test('text blur, border blur, border gradients and face textures are converted', () => {
  const clip = textClip();
  const script = JSON.parse(clip.scriptBuf);
  const stops = [
    { Color: 0x00ff00, Pos: 0 },
    { Color: 0x0000ff, Pos: 100 },
  ];
  Object.assign(script.TextData[0].Basic, { TextBlurRadius: 4 });
  Object.assign(script.TextData[0].Border, {
    BlurRadius: 6,
    Gradient: { Enable: 1, Angle: 90, ColorPos: stops },
  });
  script.Texture = { Enable: 1, File: 'p/Data/texture.png', FillMode: 1 };
  const design = parseJsonTitle(
    jsonDesign({ clips: [{ ...clip, scriptBuf: JSON.stringify(script) }] }),
  );
  const textures = new Map([
    [
      design.layers[0].text.texture,
      { image: { sha256: 'c'.repeat(64), ext: 'png' }, width: 64, height: 32 },
    ],
  ]);
  const { template, support } = convertDesign(design, {
    packFonts: fonts,
    systemFonts: new Map(),
    media: new Map(),
    textures,
  });
  const [run] = template.layers[0].runs;
  assert.equal(support.status, 'ready', support.reasons.join());
  assert.ok(run.blur > 0 && run.border.blur > run.blur);
  assert.deepEqual(
    run.border.gradient.stops.map((stop) => stop.color),
    ['#00ff00', '#0000ff'],
  );
  assert.equal(run.texture.fill, 'tile');
  assert.equal(run.texture.image.sha256, 'c'.repeat(64));
  assert.ok(run.texture.width >= 1 && run.texture.height >= 1);
  assert.equal(templateError(template), undefined);
  // A texture whose image is missing, or an animated image loop, stays reported.
  const missing = convert(design).support.reasons;
  assert.deepEqual(missing, ['texture image unavailable']);
  script.Texture = { Enable: 1, File: '', FillMode: 2, LoopPath: 'p/Data/loop.png' };
  const looped = parseJsonTitle(
    jsonDesign({ clips: [{ ...clip, scriptBuf: JSON.stringify(script) }] }),
  );
  assert.deepEqual(convert(looped).support.reasons, ['texture']);
});

test('a run-level face texture applies to its own run', () => {
  const clip = textClip();
  const script = JSON.parse(clip.scriptBuf);
  script.TextData[0].Basic.Texture = { Enable: 1, File: 'p/Data/run.png', FillMode: 0 };
  const design = parseJsonTitle(
    jsonDesign({ clips: [{ ...clip, scriptBuf: JSON.stringify(script) }] }),
  );
  const source = design.layers[0].text.runs[0].texture;
  const image = { sha256: 'd'.repeat(64), ext: 'png' };
  const { template, support } = convertDesign(design, {
    packFonts: fonts,
    systemFonts: new Map(),
    media: new Map(),
    textures: new Map([[source, { image, width: 10, height: 10 }]]),
  });
  assert.deepEqual(template.layers[0].runs[0].texture.image, image);
  assert.equal(template.layers[0].runs[0].texture.fill, 'stretch');
  assert.equal(support.status, 'ready');
});

test('localized style names and non-Latin font names resolve', () => {
  const font = (family, style, fullName) => ({
    family,
    style,
    fullName,
    legacyFamily: family,
    legacyStyle: style,
    postscriptName: '',
    advance: () => 0.5,
  });
  const pack = new Map();
  for (const item of [
    font('Leelawadee', 'Bold', 'Leelawadee Bold'),
    font('Arial Black', 'Black', 'Arial Black'),
    font('千图厚黑体', 'Regular', '千图厚黑体'),
  ])
    for (const name of [item.fullName, `${item.family} ${item.style}`])
      pack.set(normalizedFontName(name), item);
  for (const [stored, family] of [
    ['Leelawadee Negreta', 'Leelawadee'],
    ['Arial Black Normal', 'Arial Black'],
    ['千图厚黑体', '千图厚黑体'],
  ])
    assert.equal(resolveFont(stored, pack, new Map())?.font.family, family, stored);
  const shared = new Map([['poppins', font('Poppins', 'Regular', 'Poppins')]]);
  assert.deepEqual(resolveFont('Poppins Regular', new Map(), new Map(), shared)?.bundled, true);
  assert.equal(resolveFont('Nowhere Sans', pack, new Map(), shared), undefined);
});

test('caption and transition presets with drawn animations become designs', () => {
  const preset = (animation, folder = '27_text_in_x') =>
    textAnimationDesign(JSON.stringify({ animation }), folder);
  const typewriter = preset({ type: 3, name: 'Type Writer', charXml: '<x/>' }, '27_text_out_x');
  assert.deepEqual(convert(typewriter.design).template.layers[0].outAnim, {
    id: 'Type Writer',
    duration: 1,
  });
  const wipeId = 'FD4A4891-4E1C-4e05-B290-8195CC55E8C5';
  const wipe = preset({ type: 4, name: 'LinearWipe', stringParam: wipeId });
  assert.equal(convert(wipe.design).template.layers[0].inAnim.id, wipeId);
  assert.equal(
    convert(preset({ type: 3, name: 'Random' }).design).template.layers[0].inAnim.id,
    'Random',
  );
  assert.match(preset({ type: 3, name: 'Unknown animation' }).reason, /Unknown animation/);
});

const testFfmpeg = [process.env.SHRAPWILL_TEST_FFMPEG, path.resolve('../App/ffmpeg.exe')].find(
  (file) => file && fs.existsSync(file),
);

test('VP8 WebM media is imported', { skip: !testFfmpeg }, async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shrapwill-vp8-'));
  fs.mkdirSync(path.join(directory, 'Data'));
  const file = path.join(directory, 'Data', 'clip.webm');
  execFileSync(testFfmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=64x36:r=25', '-frames:v', '5'],
    ...['-c:v', 'libvpx', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', file],
  ]);
  const media = { type: 1, tlBegin: 0, tlEnd: ticks(5), filename: 'clip.webm' };
  const design = parseJsonTitle(jsonDesign({ clips: [media] }));
  const resolved = await resolveMedia(design, directory, {
    tools: mediaTools(testFfmpeg),
    dryRun: true,
  });
  fs.rmSync(directory, { recursive: true, force: true });
  const result = resolved.get(design.layers[0]);
  assert.equal(result.error, undefined);
  assert.deepEqual([result.video.ext, result.width, result.issues], ['webm', 64, []]);
});

test('--force-changed re-imports only journaled designs whose support changed', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'shrapwill-rerun-'));
  const [downloads, root] = [path.join(base, 'downloads'), path.join(base, 'pack')];
  const folder = path.join(downloads, 'title', 'Design_01', 'Data');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'data.json'), jsonDesign({ clips: [textClip()] }));
  const options = { root, systemFonts: new Map(), forceChanged: true };
  const imported = async () => (await runKind(downloads, 'title', options)).length;
  assert.equal(await imported(), 1, 'first run imports');
  assert.equal(await imported(), 0, 'unchanged support is skipped');
  const manifest = readManifest('titles', { root });
  manifest.entries[0].support = { ...manifest.entries[0].support, reasons: ['hollow text'] };
  upsertTitles(manifest.entries, { root });
  assert.equal(await imported(), 1, 'changed support is imported again');
  assert.equal(await imported(), 0);
  fs.rmSync(base, { recursive: true, force: true });
});

test(
  'font names come from the font file',
  { skip: !fs.existsSync('C:/Windows/Fonts/arial.ttf') },
  () => {
    const font = parseFont(fs.readFileSync('C:/Windows/Fonts/arial.ttf'));
    assert.equal(font.family, 'Arial');
    assert.equal(font.weight, 400);
    assert.ok(font.advance('W') > font.advance('i'));
  },
);
