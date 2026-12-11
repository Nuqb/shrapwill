import { afterEach, describe, expect, it, vi } from 'vitest';
import { previewImage } from './previewImage';

afterEach(() => vi.unstubAllGlobals());

describe('preview images', () => {
  it('requests CORS before loading so WebGL can upload asset-origin files', () => {
    const order: string[] = [];
    class FakeImage {
      set crossOrigin(value: string) {
        order.push(`crossOrigin=${value}`);
      }
      set src(value: string) {
        order.push(`src=${value}`);
      }
    }
    vi.stubGlobal('Image', FakeImage);
    previewImage('http://asset.localhost/frame.png');
    expect(order).toEqual(['crossOrigin=anonymous', 'src=http://asset.localhost/frame.png']);
  });
});
