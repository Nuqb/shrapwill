import { previewImage } from '../previewImage';
// Original video stays bundled for native export. Browser frames are lossless RGB
// extracts, avoiding Windows video decoders changing full-range channel masks.
/** Frames decoded ahead of playback, so animation does not wait on each decode. */
const readAhead = 3;
/** Read-ahead frames are released once a texture stops advancing for this long. */
const idleRelease = 1500;
export class VideoTexture {
  element = previewImage();
  private frame = 0;
  private seekingFrame = -1;
  private alive = true;
  private error = '';
  private ahead = new Map<number, Promise<HTMLImageElement>>();
  private idle: ReturnType<typeof setTimeout> | undefined;
  constructor(
    private urls: string[],
    private changed: () => void,
  ) {}
  async load() {
    if (!this.urls.length) throw Error('Missing lossless original video frames');
    this.element.src = this.urls[0];
    await this.element.decode();
    return this;
  }
  private decoded(frame: number) {
    let image = this.ahead.get(frame);
    if (!image) {
      const next = previewImage(this.urls[frame]);
      image = next.decode().then(() => next);
      this.ahead.set(frame, image);
    }
    return image;
  }
  /** Keeps only the frames after `frame` (wrapping, for looping previews) being decoded. */
  private prefetch(frame: number) {
    const wanted = new Set<number>();
    for (let step = 1; step <= Math.min(readAhead, this.urls.length - 1); step++)
      wanted.add((frame + step) % this.urls.length);
    for (const key of this.ahead.keys()) if (!wanted.has(key)) this.ahead.delete(key);
    for (const key of wanted) this.decoded(key).catch(() => this.ahead.delete(key));
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.ahead.clear(), idleRelease);
  }
  private async seek(frame: number) {
    this.seekingFrame = frame;
    try {
      const image = await this.decoded(frame);
      if (!this.alive) return;
      this.element = image;
      this.frame = frame;
      this.prefetch(frame);
    } catch {
      this.ahead.delete(frame);
      this.error = 'Original transition frame could not be decoded';
    } finally {
      this.seekingFrame = -1;
      if (this.alive) this.changed();
    }
  }
  ready(progress: number, exact: boolean) {
    if (this.error) throw Error(this.error);
    const frame = Math.min(
      this.urls.length - 1,
      Math.max(0, Math.floor(progress * this.urls.length)),
    );
    if (this.seekingFrame < 0 && frame !== this.frame) void this.seek(frame);
    return !exact || (this.frame === frame && this.seekingFrame < 0);
  }
  async samples() {
    const result: HTMLCanvasElement[] = [];
    for (let i = 0; i < 7; i++) {
      const started = performance.now();
      while (!this.ready(i / 6, true)) {
        if (performance.now() - started > 10000) throw Error('Original transition frame timed out');
        await new Promise((resolve) => setTimeout(resolve, 8));
      }
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = Math.max(
        1,
        Math.round((128 * this.element.naturalHeight) / this.element.naturalWidth),
      );
      canvas.getContext('2d')!.drawImage(this.element, 0, 0, canvas.width, canvas.height);
      result.push(canvas);
    }
    this.dispose();
    return result;
  }
  dispose() {
    this.alive = false;
    clearTimeout(this.idle);
    this.ahead.clear();
    this.element.removeAttribute('src');
  }
}
