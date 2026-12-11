import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { command: string; args: Record<string, unknown> }[] = [];
const responses = new Map<string, unknown>();
vi.mock('./client', () => ({
  desktop: true,
  assetUrl: (path: string) => 'asset://' + path,
  call: async (command: string, args: Record<string, unknown> = {}) => {
    calls.push({ command, args });
    const response = responses.get(command);
    if (response instanceof Error) throw response;
    return typeof response === 'function' ? response(args) : response;
  },
}));
const pack = await import('./contentPack');
const sha256 = 'ab'.repeat(32);

beforeEach(() => {
  calls.length = 0;
  responses.clear();
});

describe('content pack service', () => {
  it('parses only valid content-addressed names', () => {
    expect(pack.blobFromName(`${sha256.toUpperCase()}.PNG`)).toEqual({ sha256, ext: 'png' });
    expect(pack.blobFromName('../escape.png')).toBeUndefined();
    expect(pack.blobFromName(sha256)).toBeUndefined();
    expect(pack.contentBlob(sha256, 'p/ng')).toBeUndefined();
  });

  it('loads available manifests and fonts once', async () => {
    responses.set('content_pack_status', { root: 'P', available: true, source: 'default' });
    responses.set('content_manifest', ({ kind }: { kind: string }) =>
      kind === 'titles' ? { version: 1, entries: [{ id: 'a' }] } : null,
    );
    responses.set('content_fonts', [
      { family: 'F', style: 'Bold', weight: 700, sha256, ext: 'ttf' },
    ]);
    const status = await pack.reloadContentPack();
    await pack.loadContentPack();
    expect(status?.available).toBe(true);
    expect(calls.filter((c) => c.command === 'content_pack_status')).toHaveLength(1);
    expect(pack.contentManifest('titles')?.entries).toEqual([{ id: 'a' }]);
    expect(pack.contentManifest('effects')).toBeUndefined();
    expect(pack.contentFonts()).toHaveLength(1);
  });

  it('treats an unreadable pack as unavailable', async () => {
    responses.set('content_pack_status', new Error('unreadable'));
    expect(await pack.reloadContentPack()).toBeUndefined();
    expect(pack.contentManifest('titles')).toBeUndefined();
  });

  it('resolves verified blobs to cached asset URLs', async () => {
    await pack.reloadContentPack();
    calls.length = 0;
    responses.set('content_blob', ({ sha256: hash }: { sha256: string }) =>
      hash === sha256 ? 'H:/pack/content/ab/blob.png' : null,
    );
    const url = await pack.contentBlobUrl({ sha256, ext: '.png' });
    await pack.contentBlobUrl({ sha256, ext: 'png' });
    expect(url).toBe('asset://H:/pack/content/ab/blob.png');
    expect(calls).toHaveLength(1);
    expect(await pack.contentBlobUrl({ sha256: 'cd'.repeat(32), ext: 'png' })).toBeUndefined();
    expect(await pack.contentBlobUrl({ sha256: 'bad', ext: 'png' })).toBeUndefined();
  });

  it('caches blob paths', async () => {
    await pack.reloadContentPack();
    calls.length = 0;
    responses.set('content_blob', 'H:/pack/content/ab/blob.png');
    expect(await pack.contentBlobPath({ sha256, ext: 'png' })).toBe('H:/pack/content/ab/blob.png');
    await pack.contentBlobPath({ sha256, ext: '.PNG' });
    // The URL is derived from the cached path without another request.
    expect(await pack.contentBlobUrl({ sha256, ext: 'png' })).toBe(
      'asset://H:/pack/content/ab/blob.png',
    );
    expect(calls).toHaveLength(1);
  });

  it('resolves a set of blobs with one request and shares the results', async () => {
    await pack.reloadContentPack();
    calls.length = 0;
    const frames = Array.from({ length: 120 }, (_, index) => ({
      sha256: index.toString(16).padStart(64, '0'),
      ext: 'png',
    }));
    responses.set('content_blobs', ({ blobs }: { blobs: { sha256: string }[] }) =>
      blobs.map(({ sha256: hash }) => (hash.endsWith('0') ? null : `P/${hash}.png`)),
    );
    const urls = await pack.contentBlobUrls([...frames, frames[1], { sha256: 'bad', ext: 'png' }]);
    expect(calls).toHaveLength(1);
    expect(calls[0].command).toBe('content_blobs');
    expect(calls[0].args.blobs).toHaveLength(frames.length);
    expect(urls).toHaveLength(frames.length + 2);
    expect(urls[1]).toBe(`asset://P/${frames[1].sha256}.png`);
    expect(urls[frames.length]).toBe(urls[1]);
    expect(urls[0]).toBeUndefined();
    expect(urls.at(-1)).toBeUndefined();
    // Later single and batched lookups reuse the results.
    expect(await pack.contentBlobUrl(frames[2])).toBe(`asset://P/${frames[2].sha256}.png`);
    expect(await pack.contentBlobPath(frames[3])).toBe(`P/${frames[3].sha256}.png`);
    await pack.contentBlobUrls(frames.slice(0, 10));
    expect(calls).toHaveLength(1);
  });

  it('sends only blobs not already resolved', async () => {
    await pack.reloadContentPack();
    calls.length = 0;
    responses.set('content_blob', 'P/single.png');
    responses.set('content_blobs', ({ blobs }: { blobs: unknown[] }) => blobs.map(() => 'P/b.png'));
    await pack.contentBlobUrl({ sha256, ext: 'png' });
    const other = { sha256: 'cd'.repeat(32), ext: 'png' };
    const urls = await pack.contentBlobUrls([{ sha256, ext: 'png' }, other]);
    expect(urls).toEqual(['asset://P/single.png', 'asset://P/b.png']);
    expect(calls.map((c) => c.command)).toEqual(['content_blob', 'content_blobs']);
    expect(calls[1].args.blobs).toEqual([other]);
  });

  it('treats a failed batch as unavailable blobs', async () => {
    await pack.reloadContentPack();
    responses.set('content_blobs', new Error('unreadable'));
    expect(await pack.contentBlobUrls([{ sha256, ext: 'png' }])).toEqual([undefined]);
  });
});
