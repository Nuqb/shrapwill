import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { command: string; args: Record<string, unknown> }[] = [];
vi.mock('../../../services/desktop/client', () => ({
  desktop: true,
  assetUrl: (path: string) => 'asset://' + path,
  call: async (command: string, args: Record<string, unknown> = {}) => {
    calls.push({ command, args });
    if (command !== 'content_blobs') return null;
    const blobs = args.blobs as { sha256: string; ext: string }[];
    return blobs.map(({ sha256, ext }) => (sha256.startsWith('f') ? null : `P/${sha256}.${ext}`));
  },
}));
const { reloadContentPack } = await import('../../../services/desktop/contentPack');
const { textureUrls } = await import('./TextureUrls');

const hash = (index: number) => index.toString(16).padStart(64, '0');
const compiled = { './assets/grain.png': '/compiled/grain.png' };

beforeEach(async () => {
  await reloadContentPack();
  calls.length = 0;
});

describe('texture URLs', () => {
  it('resolves every pack frame of a set with one desktop request', async () => {
    const frames = Array.from({ length: 150 }, (_, index) => `${hash(index)}.png`);
    const urls = await textureUrls(frames, compiled);
    expect(calls.map((c) => c.command)).toEqual(['content_blobs']);
    expect(calls[0].args.blobs).toHaveLength(150);
    expect(urls[7]).toBe(`asset://P/${hash(7)}.png`);
    // A second load of the same set is served from the cache.
    await textureUrls(frames, compiled);
    expect(calls).toHaveLength(1);
  });

  it('keeps compiled assets local and references in order', async () => {
    const reference = { sha256: hash(3), ext: 'jpg' };
    const urls = await textureUrls(['grain.png', reference, `${hash(4)}.png`], compiled);
    expect(urls).toEqual([
      '/compiled/grain.png',
      `asset://P/${hash(3)}.jpg`,
      `asset://P/${hash(4)}.png`,
    ]);
    expect(calls[0].args.blobs).toEqual([reference, { sha256: hash(4), ext: 'png' }]);
  });

  it('needs no request when every file is compiled', async () => {
    expect(await textureUrls(['grain.png'], compiled)).toEqual(['/compiled/grain.png']);
    expect(calls).toHaveLength(0);
  });

  it('names the first texture that cannot be resolved', async () => {
    const missing = `${'f'.repeat(64)}.png`;
    await expect(textureUrls([`${hash(1)}.png`, missing, 'nope.png'], compiled)).rejects.toThrow(
      'Missing original texture ' + missing,
    );
  });
});
