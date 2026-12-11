import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  blobPath,
  journal,
  packRoot,
  readManifest,
  upsertManifest,
  writeBlob,
  writeBlobSync,
  writeFontManifest,
  writeManifest,
  files,
  hash,
} from './index.mjs';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
function temporaryPack(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shrapwill-pack-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('pack root honours explicit option, environment and default', () => {
  const previous = process.env.SHRAPWILL_CONTENT_PACK;
  try {
    process.env.SHRAPWILL_CONTENT_PACK = 'D:/Env Pack';
    assert.equal(packRoot(), path.resolve('D:/Env Pack'));
    assert.equal(packRoot('E:/Chosen'), path.resolve('E:/Chosen'));
    delete process.env.SHRAPWILL_CONTENT_PACK;
    assert.equal(packRoot(), path.resolve('H:/Video Editing/Shrapwill Content'));
  } finally {
    if (previous === undefined) delete process.env.SHRAPWILL_CONTENT_PACK;
    else process.env.SHRAPWILL_CONTENT_PACK = previous;
  }
});

test('blobs are content-addressed, deduplicated and write-once', async (t) => {
  const root = temporaryPack(t);
  const bytes = Buffer.from('texture');
  const first = await writeBlob(bytes, '.PNG', { root });
  assert.deepEqual(first, { sha256: sha(bytes), ext: 'png' });
  const file = blobPath(first, { root });
  assert.equal(file, path.join(root, 'content', first.sha256.slice(0, 2), `${first.sha256}.png`));
  const stamp = fs.statSync(file).mtimeMs;
  const source = path.join(root, 'original.png');
  fs.writeFileSync(source, bytes);
  assert.deepEqual(await writeBlob(source, 'png', { root }), first);
  assert.equal(fs.statSync(file).mtimeMs, stamp);
  assert.equal(fs.readFileSync(source, 'utf8'), 'texture', 'input is left unchanged');
  const leftovers = files(path.join(root, 'content')).filter((name) => name.endsWith('.tmp'));
  assert.deepEqual(leftovers, []);
  assert.equal(hash(fs.readFileSync(file)), first.sha256);
});

test('invalid blob extensions and references are refused', async (t) => {
  const root = temporaryPack(t);
  await assert.rejects(writeBlob(Buffer.from('x'), '../exe', { root }));
  await assert.rejects(writeBlob(Buffer.from('x'), '', { root }));
  assert.throws(() => blobPath({ sha256: '../../x', ext: 'png' }, { root }));
});

test('manifests are sorted, stable and only reference stored blobs', async (t) => {
  const root = temporaryPack(t);
  const blob = await writeBlob(Buffer.from('frame'), 'png', { root });
  const entries = [
    { id: 'b', name: 'Second', preview: blob },
    { id: 'a', name: 'First', tags: { z: 1, a: 2 } },
  ];
  const file = writeManifest('effects', entries, { root });
  const first = fs.readFileSync(file, 'utf8');
  writeManifest('effects', [...entries].reverse(), { root });
  assert.equal(fs.readFileSync(file, 'utf8'), first);
  const manifest = readManifest('effects', { root });
  assert.equal(manifest.version, 1);
  assert.deepEqual(
    manifest.entries.map((entry) => entry.id),
    ['a', 'b'],
  );
  assert.deepEqual(Object.keys(manifest.entries[0].tags), ['a', 'z']);
  assert.throws(() => writeManifest('unknown', [], { root }));
  assert.throws(() =>
    writeManifest('titles', [{ id: 'x', media: { sha256: 'f'.repeat(64), ext: 'png' } }], {
      root,
    }),
  );
  assert.throws(() => writeManifest('titles', [{ id: 'x', media: { sha256: 'bad' } }], { root }));
  assert.deepEqual(readManifest('titles', { root }), { version: 1, entries: [] });
});

test('font manifest is a sorted array of blob-backed records', async (t) => {
  const root = temporaryPack(t);
  const regular = await writeBlob(Buffer.from('regular'), 'ttf', { root });
  const bold = await writeBlob(Buffer.from('bold'), 'otf', { root });
  const file = writeFontManifest(
    [
      { family: 'Sample', style: 'Bold', weight: 700, ...bold, extra: 'dropped' },
      { family: 'Sample', style: 'Regular', weight: 400, ...regular },
    ],
    { root },
  );
  const fonts = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(
    fonts.map((font) => [font.style, font.ext]),
    [
      ['Regular', 'ttf'],
      ['Bold', 'otf'],
    ],
  );
  assert.equal(fonts[1].extra, undefined);
  assert.throws(() => writeFontManifest([{ family: 'X', style: 'Y', weight: 'bold' }], { root }));
});

test('journal records the latest status per pack', (t) => {
  const root = temporaryPack(t);
  const log = journal('effects', { root });
  assert.equal(log.has('Glow'), false);
  log.append({ pack: 'Glow', status: 'imported' });
  log.append({ pack: 'Glow', status: 'verified' });
  log.append({ pack: 'Blur', status: 'failed', reason: 'missing shader' });
  fs.appendFileSync(log.file, '{"pack":"torn"');
  assert.equal(log.status('Glow'), 'verified');
  assert.equal(log.has('Glow', 'imported'), false);
  assert.equal(log.has('Blur', 'failed'), true);
  assert.equal(log.entries().find((record) => record.pack === 'Blur').reason, 'missing shader');
  assert.ok(log.entries().every((record) => typeof record.at === 'string'));
  assert.throws(() => log.append({ pack: 'Glow', status: 'done' }));
  assert.throws(() => journal('../outside', { root }));
});

test('synchronous blobs match asynchronous ones', async (t) => {
  const root = temporaryPack(t);
  const bytes = Buffer.from('frame');
  const sync = writeBlobSync(bytes, '.WEBP', { root });
  assert.deepEqual(sync, await writeBlob(bytes, 'webp', { root }));
  const source = path.join(root, 'cover.png');
  fs.writeFileSync(source, bytes);
  assert.equal(writeBlobSync(source, 'png', { root }).sha256, sync.sha256);
  assert.throws(() => writeBlobSync(bytes, '../exe', { root }));
});

test('upserts replace entries by kind and keep the rest', (t) => {
  const root = temporaryPack(t);
  const frame = writeBlobSync(Buffer.from('frame'), 'webp', { root });
  upsertManifest('overlays', [{ kind: 'a', textures: [{ files: [frame] }] }], { root });
  upsertManifest('overlays', [{ kind: 'c' }, { kind: 'a', name: 'A' }], { root });
  upsertManifest('overlays', [{ kind: 'b', cover: frame }], { root });
  assert.deepEqual(readManifest('overlays', { root }), {
    version: 1,
    entries: [{ kind: 'a', name: 'A' }, { cover: frame, kind: 'b' }, { kind: 'c' }],
  });
  const missing = { sha256: 'f'.repeat(64), ext: 'png' };
  assert.throws(() => upsertManifest('overlays', [{ kind: 'd', cover: missing }], { root }));
  assert.throws(() => upsertManifest('overlays', [{ name: 'no kind' }], { root }));
  assert.equal(readManifest('overlays', { root }).entries.length, 3);
});
