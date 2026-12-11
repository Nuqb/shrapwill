import { afterEach, describe, expect, it, vi } from 'vitest';

const requested: string[] = [];
vi.mock('./features/preview/previewImage', () => ({
  previewImage: (url?: string) => {
    if (url !== undefined) requested.push(url);
    return { src: url ?? '', decode: () => Promise.resolve(), removeAttribute: () => {} };
  },
}));
const { VideoTexture } = await import('./features/preview/ported/VideoTexture');

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('video texture read-ahead', () => {
  afterEach(() => {
    requested.length = 0;
    vi.useRealTimers();
  });
  it('decodes the next frames while one is shown and reuses them when playback reaches them', async () => {
    const urls = Array.from({ length: 10 }, (_, index) => `frame-${index}`);
    const texture = await new VideoTexture(urls, () => {}).load();
    texture.ready(0.15, true);
    await settle();
    expect(requested).toEqual(['frame-1', 'frame-2', 'frame-3', 'frame-4']);
    expect(texture.ready(0.25, true)).toBe(false);
    await settle();
    expect(texture.ready(0.25, true)).toBe(true);
    // Frame 2 came from the read-ahead; only the new tail frame is requested.
    expect(requested.slice(4)).toEqual(['frame-5']);
    texture.dispose();
  });
  it('wraps the read-ahead for looping previews and releases it when idle', async () => {
    vi.useFakeTimers();
    const urls = ['a', 'b', 'c'];
    const texture = await new VideoTexture(urls, () => {}).load();
    texture.ready(0.99, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(requested).toEqual(['c', 'a', 'b']);
    await vi.advanceTimersByTimeAsync(2000);
    texture.ready(0.4, true);
    await vi.advanceTimersByTimeAsync(0);
    // The idle release dropped the decoded frames, so frame b is decoded again.
    expect(requested.slice(3, 4)).toEqual(['b']);
    texture.dispose();
  });
});
