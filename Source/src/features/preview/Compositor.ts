import { animatedPicture, pictureAt } from './animation';
import { EffectLayerCapture, fullFrame, isEffectLayer, neutralLayer } from './effectLayer';
import { BACKDROP_UNIT, bindBlend } from './blend';
import { FootageBlur } from './FootageBlur';
import { ProcessedAudio } from './ProcessedAudio';
import { duckGain } from './audioDucking';
import { PreviewAudio } from './audio';
import type { RenderClip, RenderPlan } from '../../types';
import { defaults, fpsOf } from '../../types';
import { createPictureProgram, needsEffectProgram } from './shader';
import { bindColorLut, bindPictureUniforms } from './picture';
import { createPreviewElement } from './mediaElements';
import {
  hasPortedShader,
  portedShader,
  supportsElementMotion,
  subscribePackPrograms,
} from './ported/registry';
import { TitleFrameCache } from './TitleFrameCache';
import { PortedPass } from './ported/PortedPass';
import { SourcePass } from './ported/SourcePass';
import { playbackCandidates } from './playbackIndex';
import { comparisonScissor, withoutFilter } from './comparison';
import { MaskTextures } from './clipMask';
import { bindPictureTransform, pictureTransform } from './pictureTransform';

// Texture unit for clip masks, above the units ported passes use.
const MASK_UNIT = 15;
type Player = {
  el: HTMLVideoElement | HTMLAudioElement | HTMLImageElement;
  tex: WebGLTexture | null;
  lut: WebGLTexture | null;
  lutKey: string;
  comparisonLut?: { lut: WebGLTexture | null; lutKey: string };
  source: string;
  gain?: GainNode;
  node?: MediaElementAudioSourceNode;
  lastUsed: number;
};
export class Compositor {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  private effectsProgramReady = false;
  private effectsProgramError?: string;
  buffer: WebGLBuffer;
  players = new Map<string, Player>();
  sound = new PreviewAudio(() => this.dirty++);
  private footageBlur = new FootageBlur(() => this.dirty++);
  private processed = new ProcessedAudio(() => this.dirty++);
  error?: string;
  dirty = 0;
  comparison: number | null = null;
  failedMedia = new Set<string>();
  private ported: PortedPass;
  private originals: SourcePass;
  private masks: MaskTextures;
  private backdrop: WebGLTexture;
  private isolatedLayer?: EffectLayerCapture;
  private effectLayers: EffectLayerCapture;
  private titles = new TitleFrameCache(() => this.dirty++);
  private drawnImages = new Map<string, HTMLImageElement>();
  private stopPackUpdates = subscribePackPrograms(() => this.dirty++);
  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
    });
    if (!gl)
      throw Error(
        'This computer could not initialize the video preview. Update your graphics driver.',
      );
    this.gl = gl;
    this.ported = new PortedPass(gl, () => this.dirty++);
    this.originals = new SourcePass(gl, () => this.dirty++);
    this.masks = new MaskTextures(gl, MASK_UNIT);
    const program = createPictureProgram(gl, false);
    this.program = program;
    this.buffer = gl.createBuffer()!;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (const [name, offset] of [
      ['position', 0],
      ['texcoord', 8],
    ] as const) {
      const loc = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 16, offset);
    }
    this.bindSamplers();
    this.backdrop = gl.createTexture()!;
    this.effectLayers = new EffectLayerCapture(gl);
    gl.activeTexture(gl.TEXTURE0 + BACKDROP_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.backdrop);
    for (const [key, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
      [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, key, value);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  resume() {
    this.sound.resume();
  }
  private bindSamplers() {
    const { gl, program } = this;
    gl.uniform1i(gl.getUniformLocation(program, 'source'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'lut'), 1);
    gl.uniform1i(gl.getUniformLocation(program, 'clipMask'), MASK_UNIT);
    gl.uniform1i(gl.getUniformLocation(program, 'backdrop'), BACKDROP_UNIT);
  }
  private enableEffects() {
    if (this.effectsProgramReady) return true;
    if (!this.effectsProgramError) {
      try {
        const program = createPictureProgram(this.gl);
        this.gl.useProgram(program);
        this.gl.deleteProgram(this.program);
        this.program = program;
        this.bindSamplers();
        this.effectsProgramReady = true;
        return true;
      } catch (error) {
        this.effectsProgramError = String(error);
      }
    }
    this.error = this.effectsProgramError;
    return false;
  }
  mediaFrame(id: string, path: string, time: number) {
    const player = this.players.get(id);
    if (!player || player.source !== path) return;
    const el = player.el;
    if (el instanceof HTMLImageElement && el.complete && el.naturalWidth) return el;
    if (!(el instanceof HTMLVideoElement) || el.seeking || el.readyState < 2) return;
    const target = Math.min(time, Math.max(0, el.duration - 0.001));
    if (Math.abs(el.currentTime - target) <= 0.003) return el;
  }

  imageForSelection(id: string) {
    return this.drawnImages.get(id);
  }
  player(rc: RenderClip) {
    let p = this.players.get(rc.clip.id);
    if (p && p.source !== rc.source) {
      this.release(rc.clip.id);
      p = undefined;
    }
    if (p) return p;
    const el = createPreviewElement(rc, (id) => {
      this.dirty++;
      if (id) this.failedMedia.add(id);
    });
    const gl = this.gl;
    p = {
      el,
      tex: rc.kind === 'video' ? gl.createTexture() : null,
      lut: rc.kind === 'video' ? gl.createTexture() : null,
      lutKey: '',
      source: rc.source,
      lastUsed: performance.now(),
    };
    if (p.tex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, p.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    this.players.set(rc.clip.id, p);
    return p;
  }
  private syncMedia(
    p: Player,
    rc: RenderClip,
    state: { plan: RenderPlan; frame: number; playing: boolean; active: boolean; rate: number },
  ) {
    const fps = fpsOf(state.plan.fps);
    const timing = {
      frame: state.frame,
      fps,
      playing: state.playing && state.active,
      duckGain: duckGain(state.plan, rc, state.frame),
      rate: state.rate,
    };
    const processed = this.processed.sync(rc, this.sound, timing);
    if (!(p.el instanceof HTMLMediaElement)) return;
    const el = p.el;
    const time = rc.clip.sourceIn + Math.max(0, state.frame - rc.clip.start) / fps;
    this.sound.sync(p, rc, state.frame, {
      ...timing,
      playing: state.playing && state.active && !processed,
    });
    const target = Math.min(time, Math.max(0, el.duration - 0.001));
    if (
      !el.seeking &&
      Number.isFinite(el.duration) &&
      Math.abs(el.currentTime - target) > (timing.playing ? 0.12 : 0.012)
    ) {
      el.currentTime = target;
    }
    if (el.playbackRate !== state.rate) el.playbackRate = state.rate;
    if (timing.playing) {
      if (el.paused) void el.play().catch(() => {});
    } else el.pause();
  }
  draw(
    plan: RenderPlan,
    frame: number,
    options: { playing: boolean; muted: boolean; volume: number; quality: number; rate?: number },
  ) {
    const { playing, muted, volume, quality } = options;
    const rate = options.rate ?? 1;
    this.sound.setOutput(volume, muted);
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 1);
    const fps = fpsOf(plan.fps);
    const { active, upcoming } = playbackCandidates(plan, frame);
    if (active.length > 8) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.error =
        'Too many layers are playing at once. Hide or mute a track to continue previewing. Your export still includes all enabled layers.';
      for (const id of [...this.players.keys()]) this.release(id);
      this.processed.destroy();
      this.footageBlur.retain(new Set());
      return;
    }
    this.error = undefined;
    this.footageBlur.retain(new Set(active.map((rc) => rc.clip.id)));
    const wanted = new Set([...active, ...upcoming].map((rc) => rc.clip.id));
    this.processed.retain(wanted);
    for (const [id] of this.players) {
      if (!wanted.has(id)) this.release(id);
    }
    let waitingForVideo = false;
    for (const rc of [...active, ...upcoming]) {
      if (isEffectLayer(rc.clip) || !rc.previewReady) continue;
      const p = this.player(rc);
      p.lastUsed = performance.now();
      this.syncMedia(p, rc, { plan, frame, playing, active: active.includes(rc), rate });
      if (
        active.includes(rc) &&
        p.el instanceof HTMLVideoElement &&
        !p.el.error &&
        (p.el.readyState < 2 || p.el.seeking)
      )
        waitingForVideo = true;
    }
    // Pausing can request a seek too. Keep the previous picture until the decoder is ready.
    if (waitingForVideo) return;
    const width = Math.round((plan.width / plan.height) * quality);
    if (this.canvas.width !== width || this.canvas.height !== quality) {
      this.canvas.width = width;
      this.canvas.height = quality;
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    this.drawnImages.clear();
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const rc of active) {
      if (isEffectLayer(rc.clip)) {
        if (this.effectsProgramReady || this.enableEffects()) this.drawEffectLayer(rc, frame, fps);
        continue;
      }
      if (!rc.previewReady) continue;
      const p = this.players.get(rc.clip.id)!;
      const pictureState = animatedPicture(
        rc.clip,
        frame,
        plan.width,
        plan.height,
        fpsOf(plan.fps),
      );
      const c = { ...rc.clip, props: pictureState.props };
      const el = p.el;
      if (rc.kind !== 'video' || !p.tex) continue;
      if (el instanceof HTMLMediaElement && el.readyState < 2) continue;
      if (el instanceof HTMLImageElement && (!el.complete || el.naturalWidth === 0)) continue;
      const cp = c.props;
      if (!this.effectsProgramReady && needsEffectProgram(c) && !this.enableEffects()) continue;
      // Layered titles show their animated frame once rendered and their poster until then.
      const blurred =
        el instanceof HTMLVideoElement
          ? this.footageBlur.frame(rc, (frame - c.start) / fps, playing, rate, fps)
          : undefined;
      const picture =
        blurred ||
        ((rc.draftTitle || TitleFrameCache.animated(rc)) &&
          this.titles.image(rc, frame, playing)) ||
        (el as TexImageSource);
      if (
        !this.originals.ready(cp, {
          elapsed: (frame - c.start) / fps,
          duration: c.duration / fps,
          fps,
          exact: !playing,
        })
      )
        continue;
      if (
        c.transition &&
        hasPortedShader(c.transition.kind) &&
        !this.ported.ready(
          c.transition.kind,
          (frame - c.start) / Math.max(1, c.transition.frames),
          false,
          c.transition.frames / fps,
        )
      )
        continue;
      const transform = pictureTransform({
        rc,
        picture: pictureState,
        frame: plan,
        at: frame,
        fps,
      });
      bindPictureTransform(gl, this.program, transform, cp);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, transform.vertices, gl.DYNAMIC_DRAW);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, p.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      } catch {
        this.error = 'Preview media could not be read. Try rebuilding preview media.';
        continue;
      }
      bindColorLut(gl, p, c);
      const moveOutline = !!(
        cp.transparentEffectEdges &&
        cp.effectStrength > 0 &&
        supportsElementMotion(portedShader(cp.originalEffect))
      );
      const source = this.originals.apply(p.tex, moveOutline ? { ...cp, originalEffect: '' } : cp, {
        elapsed: (frame - c.start) / fps,
        duration: c.duration / fps,
        fps,
        width:
          picture instanceof HTMLVideoElement
            ? picture.videoWidth
            : (picture as HTMLImageElement).naturalWidth,
        height:
          picture instanceof HTMLVideoElement
            ? picture.videoHeight
            : (picture as HTMLImageElement).naturalHeight,
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, source);
      bindPictureUniforms(gl, this.program, c, frame);
      const transition = c.transition;
      const ported =
        transition && hasPortedShader(transition.kind) && frame - c.start < transition.frames;
      if (ported) this.ported.capture(0, this.canvas.width, this.canvas.height);
      this.bindMask(rc.clip.id, c, (frame - c.start) / fps);
      if (moveOutline) this.drawMovingOutline(c, source, frame, fps);
      bindBlend(gl, this.program, this.backdrop, cp.blendMode);
      comparisonScissor(gl, this.comparison);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      if (picture instanceof HTMLImageElement) this.drawnImages.set(rc.clip.id, picture);
      gl.disable(gl.SCISSOR_TEST);
      if (this.comparison !== null) this.drawOriginal({ player: p, clip: c, frame, fps });
      if (ported && transition) {
        this.ported.frameRate = fps;
        this.ported.capture(1, this.canvas.width, this.canvas.height);
        this.ported.apply(
          transition.kind,
          (frame - c.start) / transition.frames,
          transition.frames / fps,
        );
      }
    }
  }
  /** Place the cropped and transformed asset on transparent pixels before applying camera motion. */
  private drawMovingOutline(
    c: RenderClip['clip'],
    source: WebGLTexture,
    frame: number,
    fps: number,
  ) {
    const gl = this.gl;
    const { width, height } = this.canvas;
    this.isolatedLayer ??= new EffectLayerCapture(gl);
    const surface = this.isolatedLayer.begin(width, height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    bindBlend(gl, this.program, this.backdrop, '');
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const captured = this.effectLayers.capture(width, height, surface);
    const camera = {
      ...defaults,
      originalEffect: c.props.originalEffect,
      effectStrength: c.props.effectStrength,
      effectKnobs: c.props.effectKnobs,
      effectMask: c.props.effectMask,
      effectSpeed: c.props.effectSpeed,
      effectPower: c.props.effectPower,
      effectGradual: c.props.effectGradual,
      effectBlur: c.props.effectBlur,
      effectRgb: c.props.effectRgb,
      effectLoop: c.props.effectLoop,
      effectDirection: c.props.effectDirection,
      transparentEffectEdges: true,
    };
    const moved = this.originals.apply(captured, camera, {
      elapsed: (frame - c.start) / fps,
      duration: c.duration / fps,
      fps,
      width,
      height,
    });
    gl.enable(gl.BLEND);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, fullFrame, gl.DYNAMIC_DRAW);
    const neutral = { ...c, transition: null, props: defaults };
    bindColorLut(gl, this.effectLayers.color, neutral);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, moved);
    bindPictureUniforms(gl, this.program, neutral, frame);
    bindPictureTransform(gl, this.program);
    this.bindMask(c.id, neutral, 0);
  }

  private drawEffectLayer(rc: RenderClip, frame: number, fps: number) {
    const gl = this.gl;
    const props = pictureAt(rc.clip, frame, fps);
    const timing = {
      elapsed: (frame - rc.clip.start) / fps,
      duration: rc.clip.duration / fps,
      fps,
    };
    if (!this.originals.ready(props, { ...timing, exact: false })) return;
    const { width, height } = this.canvas;
    const captured = this.effectLayers.capture(width, height);
    const source = this.originals.apply(captured, props, {
      ...timing,
      width,
      height,
    });
    const clip = neutralLayer(rc.clip);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, fullFrame, gl.DYNAMIC_DRAW);
    bindColorLut(gl, this.effectLayers.color, clip);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    bindPictureUniforms(gl, this.program, clip, frame);
    bindPictureTransform(gl, this.program);
    this.bindMask(rc.clip.id, clip, 0);
    bindBlend(gl, this.program, this.backdrop, '');
    comparisonScissor(gl, this.comparison);
    // The processed capture replaces the layers already in the framebuffer.
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.enable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }
  private bindMask(id: string, clip: RenderClip['clip'], seconds: number) {
    const masked = this.masks.bind({
      id,
      mask: clip.props.mask,
      seconds,
      size: [this.canvas.width, this.canvas.height],
    });
    this.gl.uniform1i(this.gl.getUniformLocation(this.program, 'masked'), masked ? 1 : 0);
  }
  audioStatus() {
    return this.footageBlur.status() || this.processed.status();
  }
  private drawOriginal({
    player,
    clip,
    frame,
    fps,
  }: {
    player: Player;
    clip: RenderClip['clip'];
    frame: number;
    fps: number;
  }) {
    const gl = this.gl;
    const original = withoutFilter(clip);
    const el = player.el as HTMLVideoElement | HTMLImageElement;
    player.comparisonLut ??= { lut: gl.createTexture(), lutKey: '' };
    bindColorLut(gl, player.comparisonLut, original);
    const texture = this.originals.apply(player.tex!, original.props, {
      elapsed: (frame - clip.start) / fps,
      duration: clip.duration / fps,
      width: el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth,
      height: el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight,
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    bindPictureUniforms(gl, this.program, original, frame);
    comparisonScissor(gl, this.comparison, true);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disable(gl.SCISSOR_TEST);
  }
  pause() {
    this.processed.pause();
    for (const player of this.players.values()) {
      if (player.el instanceof HTMLMediaElement) player.el.pause();
    }
  }
  release(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.el instanceof HTMLMediaElement) {
      p.el.pause();
      p.el.removeAttribute('src');
      p.el.load();
    }
    p.node?.disconnect();
    p.gain?.disconnect();
    if (p.tex) this.gl.deleteTexture(p.tex);
    if (p.lut) this.gl.deleteTexture(p.lut);
    if (p.comparisonLut?.lut) this.gl.deleteTexture(p.comparisonLut.lut);
    this.masks.release(id);
    this.players.delete(id);
  }
  destroy() {
    this.footageBlur.retain(new Set());
    this.stopPackUpdates();
    this.titles.dispose();
    this.processed.destroy();
    this.ported.dispose();
    this.originals.dispose();
    this.isolatedLayer?.dispose();
    this.effectLayers.dispose();
    this.masks.dispose();
    for (const id of [...this.players.keys()]) this.release(id);
    this.sound.destroy();
    this.gl.deleteProgram(this.program);
    this.gl.deleteBuffer(this.buffer);
  }
}
