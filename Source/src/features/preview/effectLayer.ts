// Effect layers apply an original effect to everything already drawn: the canvas
// is copied (flipped to match media textures), processed by the source pass, and
// drawn back full-frame with neutral picture settings.
import type { Clip } from '../../types';
import { defaults } from '../../types';

export class EffectLayerCapture {
  private framebuffer: WebGLFramebuffer;
  private texture: WebGLTexture;
  private size = '';
  /** Neutral color table holder for the picture program. */
  readonly color: { lut: WebGLTexture | null; lutKey: string };
  constructor(private gl: WebGL2RenderingContext) {
    this.framebuffer = gl.createFramebuffer()!;
    this.texture = gl.createTexture()!;
    this.color = { lut: gl.createTexture(), lutKey: '' };
  }
  /** Ensure the target matches project size and bind it for drawing. */
  private allocate(width: number, height: number) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    if (this.size !== `${width}/${height}`) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      this.size = `${width}/${height}`;
    }
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(
      gl.DRAW_FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.texture,
      0,
    );
  }
  begin(width: number, height: number) {
    this.allocate(width, height);
    this.gl.clearBufferfv(this.gl.COLOR, 0, new Float32Array(4));
    return this.framebuffer;
  }
  capture(width: number, height: number, isolated?: WebGLFramebuffer) {
    const gl = this.gl;
    const previous = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
    this.allocate(width, height);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, isolated ?? null);
    gl.blitFramebuffer(0, 0, width, height, 0, height, width, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, previous);
    return this.texture;
  }
  dispose() {
    this.gl.deleteFramebuffer(this.framebuffer);
    this.gl.deleteTexture(this.texture);
    this.gl.deleteTexture(this.color.lut);
  }
}

/** True for clips that apply an effect to the layers below instead of showing media. */
export function isEffectLayer(clip: Clip) {
  return !clip.mediaId && !clip.title && !!(clip.props.originalEffect || clip.props.originalFilter);
}

/** The clip as drawn back: full frame, untransformed, effect already applied. */
export function neutralLayer(clip: Clip): Clip {
  return { ...clip, props: { ...defaults, video: clip.props.video } };
}

/** Full-frame quad with media-orientation texture coordinates. */
export const fullFrame = new Float32Array(
  [
    [0, 0],
    [1, 0],
    [0, 1],
    [0, 1],
    [1, 0],
    [1, 1],
  ].flatMap(([x, y]) => [(x - 0.5) * 2, -(y - 0.5) * 2, x, y]),
);
