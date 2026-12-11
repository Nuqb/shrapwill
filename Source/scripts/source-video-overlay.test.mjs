import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  blendShaderFile,
  definitionStatus,
  videoOverlayLayout,
  videoOverlayProgram,
} from './source-video-overlay.mjs';
import { frameFilter, webpArguments } from './source-media-transitions.mjs';
import { playbackFrameOptions } from './source-pack-media.mjs';

const overlay = (video, blend, layers) =>
  `<Filter><VideoOverlay><VideoFile>${video}</VideoFile><BlendType>${blend}</BlendType>` +
  (layers ? `<MultiLayer>${layers}</MultiLayer>` : '') +
  '</VideoOverlay></Filter>';

function packFiles(entries) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shrapwill-overlay-test-'));
  for (const [name, text] of Object.entries(entries))
    fs.writeFileSync(path.join(directory, name), text);
  return { directory, all: Object.keys(entries).map((name) => path.join(directory, name)) };
}

test('labels definitions that are not a single GPU program', () => {
  assert.equal(definitionStatus(overlay('a.mp4', 0, 'a.ml')), 'videooverlay');
  assert.equal(definitionStatus('<Filter><SensetimeSticker/></Filter>'), 'requires-face-landmarks');
  assert.equal(
    definitionStatus('<Filter><Astral><AstralFile>a.png</AstralFile></Astral>'),
    'astral',
  );
  assert.equal(definitionStatus('<Filter><SVGOverlay/></Filter>'), 'svg-overlay');
  assert.equal(
    definitionStatus('<GPUFilter><ConfigFile>a</ConfigFile><ConfigFile>b</ConfigFile>'),
    'multi-pass-definition',
  );
  assert.equal(
    definitionStatus('<GPUFilter><ConfigFile>a.conf</ConfigFile></GPUFilter>'),
    undefined,
  );
});

test('reads packed matte layers, solid layers and single-video overlays', () => {
  const ml = '<Layers><Layer File="A_L0.MP4" AlphaLayer = "1" BlendType = "6"/> </Layers>';
  const { directory, all } = packFiles({ 'A.mp4': '', 'A_L0.mp4': '', 'A.ml': ml });
  const layered = videoOverlayLayout(overlay('A.mp4', 2, 'A.ml'), all);
  assert.equal(path.basename(layered.matte), 'A_L0.mp4');
  assert.equal(path.basename(layered.color), 'A.mp4');
  assert.deepEqual([layered.blend, layered.blendSource], [6, 'layer']);
  const solid = videoOverlayLayout(overlay('A_L0#FFFFFF.mp4', 8, 'missing.ml'), all);
  assert.deepEqual([solid.solid, solid.blend], [[1, 1, 1], 8]);
  const single = videoOverlayLayout(overlay('A.mp4', 9), all);
  assert.deepEqual([single.matte, single.blend, single.blendSource], [undefined, 9, 'overlay']);
  assert.equal(
    videoOverlayLayout(overlay('A.mp4', 100), all).status,
    'videooverlay-unmapped-blend:100',
  );
  assert.equal(videoOverlayLayout(overlay('B.mp4', 0), all).status, 'videooverlay-missing-media');
  fs.rmSync(directory, { recursive: true });
});

test('builds effect and transition programs around the original blend program', (context) => {
  if (!fs.existsSync(blendShaderFile)) return context.skip('original blend program not installed');
  const store = {
    video: () => ({ files: [{ sha256: '0'.repeat(64), ext: 'mp4' }], width: 1920, height: 1080 }),
    source: (file, role) => ({ role }),
  };
  const layout = { matte: 'm.mp4', color: 'c.mp4', blend: 0, blendSource: 'layer' };
  const effect = videoOverlayProgram(layout, { sceneInputs: 1, store });
  assert.match(effect.body, /#define INPUT2\(p\) packedLayer\(p\)/);
  assert.match(effect.preamble, /param_Blend 0\n.*\n.*\n#define param_TexWidth 1920/);
  assert.deepEqual(effect.inputs, ['INPUT1', 'INPUT2', 'INPUT3']);
  const transition = videoOverlayProgram(layout, { sceneInputs: 2, store });
  assert.match(transition.body, /#define INPUT1\(p\) switchedScene\(p\)/);
  assert.match(transition.body, /vec3 BlendFunc\(vec3 s, vec3 d, int id\)/);
  assert.equal(transition.textures.length, 2);
});

test('playback frames are bounded lossy WebP; native export keeps the original video', () => {
  assert.deepEqual(playbackFrameOptions, { maxFrames: 120, maxSide: 1280, quality: 90 });
  const [flag, filter, ...rest] = frameFilter({ step: 3, maxSide: 1280 });
  assert.equal(flag, '-vf');
  assert.match(filter, /^select='not\(mod\(n\\,3\)\)',scale=w='min\(1280,iw\)':h='min\(1280,ih\)'/);
  assert.match(filter, /force_original_aspect_ratio=decrease/);
  assert.deepEqual(rest, ['-fps_mode', 'passthrough']);
  assert.deepEqual(frameFilter(), []);
  assert.deepEqual(webpArguments(90).slice(2, 6), ['-lossless', '0', '-quality', '90']);
  assert.deepEqual(webpArguments().slice(2, 4), ['-lossless', '1']);
});
