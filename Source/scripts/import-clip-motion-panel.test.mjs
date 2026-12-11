import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clipMotionEntry,
  programsByFolder,
  unavailableReason,
} from './import-clip-motion-panel.mjs';

const info = (title, sub) => ({ titles: { en: title }, slug: title, element_sub_type: sub });
const program = (folder, extra) => ({
  kind: `fx_script_28_${folder.toLowerCase()}`,
  pack: `Download/Library/resClipMotion/${folder}`,
  family: 'motion',
  ...extra,
});

test('a combo shader program is linked under the combo scene', () => {
  const entry = clipMotionEntry({
    directory: 'X:/resClipMotion/28_Bounce_1',
    info: info('Bounce_1', 2803),
    timing: 'combo',
    program: program('28_Bounce_1', { status: 'shader', requires: [] }),
  });
  assert.equal(entry.scene, 'animation_scene_combo');
  assert.equal(entry.category, 'Combo');
  assert.equal(entry.shaderKind, 'fx_script_28_28_bounce_1');
  assert.equal(entry.titles, false);
  assert.equal(entry.unavailable, undefined);
  assert.match(entry.id, /^motion:clip:/);
  assert.deepEqual(entry.source, { pack: '28_Bounce_1' });
});

test('keyframe motions keep their curves and id', () => {
  const curve = { id: 'motion:clip:Boom', name: 'Boom', curves: { Opacity: [] }, duration: 2 };
  const entry = clipMotionEntry({
    directory: 'X:/resClipMotion/28_Motion_In_Boom',
    info: info('Boom', 2801),
    timing: 'in',
    curve,
  });
  assert.equal(entry.id, 'motion:clip:Boom');
  assert.deepEqual(entry.curves, { Opacity: [] });
  assert.equal(entry.shaderKind, undefined);
});

test('programs that cannot run are listed with a reason', () => {
  const blocked = program('28_X', { status: 'requires-host-api:FloatPtr' });
  const entry = clipMotionEntry({
    directory: 'X:/resClipMotion/28_X',
    info: info('X', 2802),
    timing: 'out',
    program: blocked,
  });
  assert.equal(entry.scene, 'animation_scene_out');
  assert.match(entry.unavailable, /FloatPtr/);
  assert.match(unavailableReason(undefined), /could not be converted/);
  assert.match(
    unavailableReason({ status: 'shader', requires: ['not-a-real-feature'] }),
    /not-a-real-feature/,
  );
});

test('the runnable, current translation of a folder wins', () => {
  const programs = programsByFolder([
    program('28_A', { status: 'shader', legacy: true }),
    program('28_A', { status: 'shader', kind: 'current' }),
    program('28_A', { status: 'unsupported-script:x', kind: 'failed' }),
    { id: 'motion:clip:other', curves: {} },
  ]);
  assert.equal(programs.get('28_A').kind, 'current');
  assert.equal(programs.size, 1);
});
