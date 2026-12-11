import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  audioFile,
  audioRole,
  clipMotion,
  libraryItem,
  legacyMotionCurves,
  simplify,
  textAnimation,
  textPreviewFile,
  voiceEffect,
  voiceEffectMap,
  webmHasAlpha,
} from './source-motion-media.mjs';

const script = path.join(import.meta.dirname, 'import-source-motion-media.mjs');
const presets = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, '../src/features/audio/presets.json'), 'utf8'),
);

function temporary() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'shrapwill-motion-media-'));
}
function pack(root, folder, name, files) {
  const directory = path.join(root, folder, name);
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), content);
  }
  return directory;
}
const resinfo = (slug, sub, category = 'In') =>
  JSON.stringify({
    slug,
    element_sub_type: sub,
    titles: { en: slug.replaceAll('_', ' ') },
    categories: [{ name: category }],
  });

test('title previews prefer the panel swatch, then the local preview or single widescreen movie', (t) => {
  const root = temporary();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const wide = path.join('16_9', 'My Video-38.mp4');
  const directory = pack(root, 'text', 'reveal', { [wide]: '' });
  assert.equal(textPreviewFile(directory), wide);
  fs.writeFileSync(path.join(directory, '16_9', 'extra.mp4'), '');
  assert.equal(textPreviewFile(directory), undefined);
  fs.writeFileSync(path.join(directory, 'Preview.mp4'), '');
  assert.equal(textPreviewFile(directory), 'Preview.mp4');
  fs.writeFileSync(path.join(directory, 'previewVideo.mp4'), '');
  assert.equal(textPreviewFile(directory), 'previewVideo.mp4');
});
const keyFrame = (keys) => ({
  parameter: JSON.stringify({
    Version: 2,
    keyframeSets: keys.map(([time, value, extra = {}]) => ({
      _time: time,
      _value: value,
      Interpolation: 1,
      ...extra,
    })),
  }),
});
const motionData = JSON.stringify({
  outPoint: 20000000,
  effectChain: {
    effectList: [
      {
        id: 'video/effect/motion',
        paramMapList: [
          {
            name: 'Scale_x',
            keyFrame: keyFrame([
              [0, 20, { Interpolation: 15, _rightDerivative: 0.5 }],
              [1.96, 100, { Interpolation: 13, _leftDerivative: 0.9, _leftDerivativeY: 500 }],
            ]),
          },
          {
            name: 'Opacity',
            keyFrame: keyFrame([
              [0, 0],
              [0.5, 100],
            ]),
          },
        ],
      },
    ],
  },
});
const legacyXml = `<NLEMotion><Motion><MotionPositionList>
<Point XPos="0.5" YPos="-0.5"/><Point XPos="0.5" YPos="-0.5"/>
<Point XPos="0.5" YPos="0.5"/><Point XPos="0.5" YPos="0.5"/><Point XPos="0.5" YPos="0.5"/>
<Point XPos="0.5" YPos="0.5"/><Point XPos="0.5" YPos="0.5"/><Point XPos="0.5" YPos="0.5"/>
</MotionPositionList><MotionEffectList>
<MotionEffect KeyFrame="0" scaleX="0.5" scaleY="0.5" alpha="0" rotate="0"/>
<MotionEffect KeyFrame="0.5" scaleX="1" scaleY="1" alpha="100" rotate="90"/>
<MotionEffect KeyFrame="1" scaleX="1" scaleY="1" alpha="100" rotate="0"/>
</MotionEffectList></Motion></NLEMotion>`;
// Minimal Matroska-like header bytes with AlphaMode = 1.
const alphaWebm = Buffer.concat([
  Buffer.from('\x1aE\xdf\xa3V_VP8'),
  Buffer.from([0x53, 0xc0, 0x81, 0x01]),
]);

test('simplify keeps ends and stays within tolerance', () => {
  const points = Array.from({ length: 101 }, (_, i) => [i / 100, Math.sin((i / 100) * Math.PI)]);
  const reduced = simplify(points, 0.002);
  assert.ok(reduced.length < 40);
  assert.deepEqual([reduced[0], reduced.at(-1)], [points[0], points.at(-1)]);
  for (const [t, v] of points) {
    const i = reduced.findIndex((p) => p[0] >= t);
    const [a, b] = i <= 0 ? [reduced[0], reduced[1]] : [reduced[i - 1], reduced[i]];
    const lerp = a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0] || 1);
    assert.ok(Math.abs(lerp - v) <= 0.0021);
  }
});

test('older XML motions follow their path anchors at each key time', () => {
  const curves = legacyMotionCurves(legacyXml);
  assert.deepEqual(Object.keys(curves).sort(), [
    'Opacity',
    'Position_x',
    'Position_y',
    'Rotation',
    'Scale_x',
    'Scale_y',
  ]);
  assert.deepEqual(
    curves.Position_y.map((k) => [k.time, k.value]).filter(([t]) => t === 0 || t === 0.5),
    [
      [0, -0.5],
      [0.5, 0.5],
    ],
  );
  assert.deepEqual(
    curves.Scale_x.map((k) => k.value),
    [50, 100, 100],
  );
  assert.deepEqual(
    curves.Rotation.map((k) => [k.time, k.value]),
    [
      [0, 0],
      [0.5, 90],
      [1, 0],
    ],
  );
  assert.ok(curves.Opacity.every((k) => k.interpolation === 1));
  assert.throws(
    () => legacyMotionCurves(legacyXml.replace(/(<Point[^>]*\/>\s*){2}/, '')),
    /path has/,
  );
});

test('clip motions keep Bezier keyframes in the source shape', () => {
  const root = temporary();
  const directory = pack(root, 'resClipMotion', '28_Motion_In_Bounce', {
    'resinfo.json': resinfo('Motion_In_Bounce', 2801),
    'Data/data.json': motionData,
  });
  const { entry } = clipMotion(directory);
  assert.equal(entry.id, 'motion:clip:Motion_In_Bounce');
  assert.equal(entry.scene, 'animation_scene_in');
  assert.equal(entry.duration, 2);
  assert.equal(entry.titles, false);
  assert.deepEqual(entry.curves.Scale_x[1], {
    time: 1.96,
    value: 100,
    leftDerivative: 0.9,
    rightDerivative: undefined,
    leftDerivativeY: 500,
    rightDerivativeY: undefined,
    interpolation: 13,
  });
  const shader = pack(root, 'resClipMotion', '28_Shader', {
    'resinfo.json': resinfo('Shader', 2802),
    'Data/filter.xml': '<Filter/>',
  });
  assert.equal(clipMotion(shader).status, 'deferred');
  fs.rmSync(root, { recursive: true });
});

test('text animations become title motions or visible unavailable entries', () => {
  const root = temporary();
  const motion = pack(root, 'resTextAnimation', '27_text_in_Zoom', {
    'resinfo.json': resinfo('text_in_Zoom', 2701),
    'Data/data.json': motionData,
  });
  assert.equal(textAnimation(motion).entry.titles, true);
  const template = pack(root, 'resTextAnimation', '27_text_out_Template', {
    'resinfo.json': resinfo('text_out_Template', 2702, 'Out'),
    'Data/data.json': JSON.stringify({ animation: { type: 5, stringParam: 'MG_2d_09' } }),
  });
  const result = textAnimation(template);
  assert.equal(result.motionGraphics, 'MG_2d_09');
  assert.equal(result.entry.scene, 'animation_scene_out');
  assert.match(result.entry.unavailable, /motion graphics template/);
  fs.rmSync(root, { recursive: true });
});

test('voice effects map onto existing presets or explain why not', () => {
  for (const mapping of Object.values(voiceEffectMap)) {
    const id = mapping.voiceFilter ?? mapping.voiceCharacter;
    const table = mapping.voiceFilter ? presets.filters : presets.characters;
    assert.ok(table[id], `${id} is a built-in preset`);
  }
  const root = temporary();
  const echo = pack(root, 'audioeffect', '15_Echo', {
    'Data/data.xml':
      '<Property key="Effect.EchoDelay" type="int" value="350"/><Property key="Effect.EchoGain" type="double" value="0.5"/>',
  });
  assert.deepEqual(voiceEffect(echo).parameters, { EchoDelay: 350, EchoGain: 0.5 });
  assert.equal(voiceEffect(echo).voiceFilter, 'echo');
  const circular = pack(root, 'audioeffect', '15_voice_change_circular', {
    'Data/description.json': JSON.stringify({
      params: [{ name: 'speed_level', default_value: 0 }],
    }),
  });
  assert.equal(voiceEffect(circular).status, 'unavailable');
  fs.rmSync(root, { recursive: true });
});

test('webm alpha detection reads the AlphaMode header element', () => {
  const root = temporary();
  fs.writeFileSync(path.join(root, 'a.webm'), alphaWebm);
  fs.writeFileSync(path.join(root, 'b.webm'), Buffer.from('V_VP9'));
  assert.equal(webmHasAlpha(path.join(root, 'a.webm')), true);
  assert.equal(webmHasAlpha(path.join(root, 'b.webm')), false);
  fs.rmSync(root, { recursive: true });
});

test('importer writes manifests, blobs and journals into a scratch pack and resumes', () => {
  const downloads = temporary();
  const root = temporary();
  pack(downloads, 'resClipMotion', '28_Motion_In_Bounce', {
    'resinfo.json': resinfo('Motion_In_Bounce', 2801),
    'Data/data.json': motionData,
  });
  pack(downloads, 'resClipMotion', '28_Motion_Broken', {
    'resinfo.json': resinfo('Motion_Broken', 2801),
    'Data/data.json': '{"effectChain":{"effectList":[]}}',
  });
  const run = () =>
    execFileSync(
      process.execPath,
      [script, '--downloads', downloads, '--root', root, '--only', 'motions'],
      {
        encoding: 'utf8',
      },
    );
  assert.match(run(), /"imported":1.*"failed":1/);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifests/motions.json'), 'utf8'));
  assert.equal(manifest.version, 1);
  assert.deepEqual(
    manifest.entries.map((e) => e.id),
    ['motion:clip:Motion_In_Bounce'],
  );
  const journal = fs.readFileSync(path.join(root, 'journal/resClipMotion.jsonl'), 'utf8');
  assert.match(journal, /"status":"verified"/);
  assert.match(journal, /"status":"failed","reason":"The motion has no transform keyframes."/);
  assert.match(run(), /"imported":0,"skipped":1/);
  fs.rmSync(downloads, { recursive: true });
  fs.rmSync(root, { recursive: true });
});

test('library audio keeps every content category and drops feeds, pricing and test labels', (t) => {
  const root = temporary();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const categories = [
    'Premium',
    'Whoosh',
    'Trending',
    'Transition',
    'thums_preview_check',
    'Whoosh',
  ]
    .concat(['frank20231031', 'lf_yunying1', 'Test Audio limi3', 'Free', 'Staff Pick'])
    .map((name) => ({ name }));
  const directory = pack(root, 'audio', '6_Swish', {
    'resinfo.json': JSON.stringify({
      slug: 'Swish',
      element_sub_type: 602,
      titles: { en: 'Swish' },
      categories,
    }),
  });
  assert.deepEqual(libraryItem(directory, audioRole(directory)), {
    id: 'audio:sfx:Swish',
    role: 'sound-effect',
    name: 'Swish',
    category: 'Whoosh',
    categories: ['Whoosh', 'Transition', 'Staff Pick'],
  });
  const music = pack(root, 'audio', '6_Song', { 'resinfo.json': resinfo('Song', 601) });
  assert.equal(audioRole(music), 'music');
  assert.equal(
    audioRole(pack(root, 'audio', '6_Odd', { 'resinfo.json': resinfo('Odd', 7) })),
    undefined,
  );
});

test('audio files are recognized by content, including sound downloads saved as .cof', (t) => {
  const root = temporary();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(16)]);
  const sound = pack(root, 'resAudioSound', '47_Pop', { 'Data/downloadCommonCfg.cof': mp3 });
  assert.deepEqual(audioFile(sound, 'downloadcommoncfg.cof'), {
    file: path.join(sound, 'Data', 'downloadCommonCfg.cof'),
    ext: 'mp3',
  });
  const wave = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE')]);
  const named = pack(root, 'audio', '6_Tone', { 'Data/Tone.wav': wave });
  assert.equal(audioFile(named, '').ext, 'wav');
  const config = pack(root, 'resAudioSound', '47_Bad', { 'Data/downloadCommonCfg.cof': '{}' });
  assert.equal(audioFile(config, 'downloadcommoncfg.cof'), undefined);
});
