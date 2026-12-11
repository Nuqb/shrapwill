// Frame-anchored clip masks (split-screen cells). Mirrors `model/clip_mask.rs`:
// keys hold nonzero-filled polygons in frame-normalized coordinates; matching
// keys interpolate linearly, mismatched keys hold the earlier one, and the nearest
// key holds outside the key range. Export rasterizes the same shapes natively.
import type { ClipMask, MaskKey } from '../../types';

export type MaskShape = { opacity: number; paths: [number, number][][] };

const sameStructure = (a: MaskKey, b: MaskKey) =>
  a.paths.length === b.paths.length && a.paths.every((p, i) => p.length === b.paths[i].length);

/** The mask `seconds` after its clip starts. */
export function maskAt(mask: ClipMask, seconds: number): MaskShape {
  const keys = mask.keys;
  if (!keys.length) return { opacity: 0, paths: [] };
  const first = keys[0],
    last = keys[keys.length - 1];
  if (seconds <= first.at) return first;
  if (seconds >= last.at) return last;
  let next = 1;
  while (keys[next].at <= seconds) next++;
  const a = keys[next - 1],
    b = keys[next];
  if (!sameStructure(a, b) || b.at <= a.at) return a;
  const t = (seconds - a.at) / (b.at - a.at);
  const mix = (x: number, y: number) => x + (y - x) * t;
  return {
    opacity: mix(a.opacity, b.opacity),
    paths: a.paths.map((path, i) =>
      path.map(
        (point, j) =>
          [mix(point[0], b.paths[i][j][0]), mix(point[1], b.paths[i][j][1])] as [number, number],
      ),
    ),
  };
}

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Paints the shape as white with alpha equal to coverage times opacity. */
export function paintMask(context: Context2D, shape: MaskShape, width: number, height: number) {
  context.clearRect(0, 0, width, height);
  const opacity = Math.min(1, Math.max(0, shape.opacity));
  if (opacity <= 0) return;
  context.beginPath();
  for (const path of shape.paths) {
    if (path.length < 3) continue;
    context.moveTo(path[0][0] * width, path[0][1] * height);
    for (const [x, y] of path.slice(1)) context.lineTo(x * width, y * height);
    context.closePath();
  }
  context.fillStyle = `rgba(255,255,255,${opacity})`;
  context.fill('nonzero');
}

type Entry = { texture: WebGLTexture; key: string };
type MaskRequest = { id: string; mask?: ClipMask; seconds: number; size: [number, number] };

/** One mask texture per masked clip, redrawn only when its shape or size changes. */
export class MaskTextures {
  private entries = new Map<string, Entry>();
  private canvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  constructor(
    private gl: WebGL2RenderingContext,
    private unit: number,
  ) {}
  private context([width, height]: [number, number]) {
    this.canvas ??=
      typeof OffscreenCanvas === 'undefined'
        ? document.createElement('canvas')
        : new OffscreenCanvas(width, height);
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    return this.canvas.getContext('2d') as Context2D;
  }
  private upload(shape: MaskShape, size: [number, number]) {
    const gl = this.gl;
    paintMask(this.context(size), shape, size[0], size[1]);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas!);
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, name, gl.LINEAR);
    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
  }
  /** Binds the clip's mask to the mask unit; returns false when the clip is unmasked. */
  bind({ id, mask, seconds, size }: MaskRequest) {
    if (!mask) return false;
    const gl = this.gl;
    const shape = maskAt(mask, seconds);
    const key = `${size[0]}x${size[1]}:${JSON.stringify(shape)}`;
    let entry = this.entries.get(id);
    if (!entry) {
      entry = { texture: gl.createTexture()!, key: '' };
      this.entries.set(id, entry);
    }
    gl.activeTexture(gl.TEXTURE0 + this.unit);
    gl.bindTexture(gl.TEXTURE_2D, entry.texture);
    if (entry.key !== key) {
      this.upload(shape, size);
      entry.key = key;
    }
    gl.activeTexture(gl.TEXTURE0);
    return true;
  }
  release(id: string) {
    const entry = this.entries.get(id);
    if (entry) this.gl.deleteTexture(entry.texture);
    this.entries.delete(id);
  }
  dispose() {
    for (const id of [...this.entries.keys()]) this.release(id);
  }
}
