import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readManifest } from './source-pack/index.mjs';
import { coverColor, distinctNames, soundCategories, soundId, soundName } from './sound-folder.mjs';

const script = path.join(import.meta.dirname, 'import-sound-folder.mjs');

test('sound names drop download-site tags, ids and shouting', () => {
  assert.equal(soundName('a/Bruh - Sound Effect (HD) (320 kbps).mp3'), 'Bruh');
  assert.equal(soundName('y2mate.com - he walk.mp3'), 'He Walk');
  assert.equal(
    soundName('freesound_community-cash-register-purchase-87313.mp3'),
    'Cash Register Purchase',
  );
  assert.equal(soundName('valorant-theme-extended-mp3cut_TE5PFlz.mp3'), 'Valorant Theme Extended');
  assert.equal(soundName('METAL HIT (1).wav'), 'Metal Hit 1');
  assert.equal(soundName('SHEESH SOUND EFFECT.mp3'), 'Sheesh');
  assert.equal(soundName('RPK.mp3'), 'RPK');
  assert.equal(soundName('AK47 Assault Rifle-SoundBible.com-1510616487.mp3'), 'AK47 Assault Rifle');
  assert.equal(soundName('ui-pop-up-14-197900.mp3'), 'UI Pop Up 14');
  assert.equal(soundName('Whoosh_Panoramed_12.wav'), 'Whoosh Panoramed 12');
  assert.equal(soundName('pack/Swoosh Sounds - pack 2/01.wav'), 'Swoosh Sounds Pack 2 01');
  assert.equal(soundName('230 mixed sound effcts/1-108.mp3'), 'Mixed Sound Effcts 1 108');
  assert.equal(soundName('M14.mp3'), 'M14');
});

test('categories come from sub-folders first, then the file name', () => {
  const options = { skipLevels: 1 };
  assert.deepEqual(soundCategories('450 cinematic/Camera/01 Camera.wav', options), [
    'Camera & Film',
  ]);
  assert.deepEqual(soundCategories('336 SFX/GUN SFX/Rifles/AK47/ak47-1.wav', options), ['Guns']);
  assert.deepEqual(
    soundCategories('450 cinematic/Epic Cinematic Trailer Impact - Pack 2/a.wav', options),
    ['Impact', 'Cinematic'],
  );
  assert.deepEqual(soundCategories('336 SFX/MIX/Cash Register 1.wav', options), ['Money']);
  // The skipped collection folder ("cinematic") does not tag every file.
  assert.deepEqual(soundCategories('450 cinematic/mix/panoramic.wav', options), ['Other']);
});

test('a folder default applies only when no keyword matches', () => {
  const options = { skipLevels: 1, defaults: { '230 mixed': 'Memes' } };
  assert.deepEqual(soundCategories('230 mixed/uh.mp3', options), ['Memes']);
  assert.deepEqual(soundCategories('230 mixed/sub/uh.mp3', options), ['Memes']);
  assert.deepEqual(soundCategories('230 mixed/Discord notification.mp3', options), [
    'Notification',
  ]);
  assert.deepEqual(soundCategories('other/uh.mp3', { ...options, fallback: 'Misc' }), ['Misc']);
});

test('ids are stable per collection and repeated names are numbered', () => {
  assert.equal(
    soundId('pack', '336 SFX/HITS/Deep hit.wav'),
    'audio:sfx:pack:336_sfx_hits_deep_hit',
  );
  const named = distinctNames([{ name: 'Whoosh' }, { name: 'whoosh' }, { name: 'Hit' }]);
  assert.deepEqual(
    named.map((e) => e.name),
    ['Whoosh', 'whoosh (2)', 'Hit'],
  );
  assert.match(coverColor('Whoosh'), /^[0-9a-f]{6}$/);
  assert.equal(coverColor('Whoosh'), coverColor('Whoosh'));
});

/** A short silent 16-bit mono PCM WAV; `seed` changes the bytes so hashes differ. */
function wav(samples, seed = 0) {
  const data = Buffer.alloc(samples * 2);
  data.writeInt16LE(seed, 0);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(16000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

test('the importer lists each distinct file once and replaces its collection on re-run', (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'shrapwill-sound-folder-'));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const folder = path.join(work, 'downloads');
  const root = path.join(work, 'pack');
  const put = (relative, bytes) => {
    fs.mkdirSync(path.dirname(path.join(folder, relative)), { recursive: true });
    fs.writeFileSync(path.join(folder, relative), bytes);
  };
  put('Pack/WHOOSHES/Deep whoosh.wav', wav(4000, 1));
  put('Pack/MIX/Deep whoosh.wav', wav(4000, 1)); // byte-identical copy
  put('Pack/HITS/Deep hit.wav', wav(8000, 2));
  put('Pack/MIX/notes.txt', 'not audio');
  const original = fs.readFileSync(path.join(folder, 'Pack/HITS/Deep hit.wav'));
  const importArgs = ['--folder', folder, '--collection', 'test-pack', '--root', root];
  const runImport = () =>
    execFileSync(process.execPath, [script, ...importArgs, '--skip-levels', '1'], {
      encoding: 'utf8',
    });

  const output = runImport();
  assert.match(output, /"files":3,"skipped":1,"failed":0,"copies":1/);
  const entries = readManifest('audio', { root }).entries;
  assert.equal(entries.length, 2);
  const hit = entries.find((e) => e.name === 'Deep Hit');
  assert.deepEqual(hit.categories, ['Impact']);
  assert.equal(hit.role, 'sound-effect');
  assert.equal(hit.duration, 1);
  assert.equal(hit.source.collection, 'test-pack');
  const blob = path.join(root, 'content', hit.file.sha256.slice(0, 2), `${hit.file.sha256}.wav`);
  assert.deepEqual(fs.readFileSync(blob), original);
  assert.equal(hit.cover.ext, 'png');
  const cover = path.join(root, 'content', hit.cover.sha256.slice(0, 2), `${hit.cover.sha256}.png`);
  assert.equal(fs.readFileSync(cover).subarray(1, 4).toString('latin1'), 'PNG');
  assert.deepEqual(fs.readFileSync(path.join(folder, 'Pack/HITS/Deep hit.wav')), original);

  runImport();
  assert.equal(readManifest('audio', { root }).entries.length, 2);
});
