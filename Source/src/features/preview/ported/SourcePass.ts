import type { Properties } from '../../../types';
import { activeRig } from '../../puppet/rig';
import { puppetProgram } from '../../puppet/shader';
import { contentLibrary } from '../../../services/desktop/contentLibrary';
import { PortedPass } from './PortedPass';
import { knownProgramKind } from './registry';
import letterbox from './letterbox.json' with { type: 'json' };

/**
 * Effect and filter recipes drawn for a clip. A recipe whose content pack is not installed
 * is left out (the clip is drawn without it and the inspector reports it unavailable).
 */
function appliedRecipes(props: Properties) {
  return (
    [
      [props.originalEffect, props.effectStrength ?? 1],
      [props.originalFilter, (props.filterStrength ?? 1) * (props.grade?.lutStrength ?? 1)],
    ] as const
  ).filter(([kind, strength]) => kind && strength > 0 && knownProgramKind(kind));
}

function effectClock(
  timing: { elapsed: number; duration: number; fps?: number },
  settings?: Properties,
) {
  const fps = timing.fps ?? 30;
  if (settings?.originalEffect === letterbox.kind && settings.effectRange) {
    const [start, end] = settings.effectRange;
    timing = {
      ...timing,
      elapsed: timing.elapsed - start / fps,
      duration: Math.max(1 / fps, Math.min(timing.duration, end / fps) - start / fps),
    };
  }
  const both = settings?.effectDirection === 'both';
  const opposite = settings?.effectDirection === 'opposite';
  if (!both && !settings?.effectLoop) return { ...timing, sign: opposite ? -1 : 1 };
  const frames = settings?.effectLoop
    ? Math.max(1, Math.round(fps))
    : Math.round(timing.duration * fps);
  const leg = Math.max(1, both ? Math.ceil(frames / 2) : frames);
  const frame = Math.round(timing.elapsed * fps);
  return {
    elapsed: (frame % leg) / fps,
    duration: leg / fps,
    sign: opposite || (both && Math.floor(frame / leg) % 2 === 1) ? -1 : 1,
  };
}

export class SourcePass {
  private pass: PortedPass;
  private framebuffer: WebGLFramebuffer;
  private textures: WebGLTexture[];
  private sizes = ['', ''];
  constructor(
    private gl: WebGL2RenderingContext,
    changed: () => void,
  ) {
    this.pass = new PortedPass(gl, changed);
    this.framebuffer = gl.createFramebuffer()!;
    this.textures = [gl.createTexture()!, gl.createTexture()!];
  }
  ready(
    props: Properties,
    timing: { elapsed: number; duration: number; fps?: number; exact?: boolean },
  ) {
    this.pass.frameRate = timing.fps ?? 30;
    const kinds = appliedRecipes(props).map(([kind]) => kind);
    if (activeRig(props.puppet)) kinds.unshift(puppetProgram.kind);
    return kinds.every((kind) => {
      this.pass.effectSettings = kind === props.originalEffect ? props : undefined;
      const clock = effectClock(timing, this.pass.effectSettings);
      return this.pass.ready(
        kind,
        clock.elapsed / Math.max(clock.duration, 0.000001),
        timing.exact ?? true,
        clock.duration,
      );
    });
  }
  private output(index: number, width: number, height: number) {
    const gl = this.gl,
      output = this.textures[index],
      key = `${width}/${height}`;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, output);
    if (this.sizes[index] !== key) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      this.sizes[index] = key;
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, output, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw Error('Cannot allocate original effect target');
    return output;
  }
  apply(
    input: WebGLTexture,
    props: Properties,
    timing: { elapsed: number; duration: number; width: number; height: number; fps?: number },
  ) {
    const applied = appliedRecipes(props).map(([kind, strength]) => ({
      kind,
      strength,
      ...effectClock(timing, kind === props.originalEffect ? props : undefined),
    }));
    const a = props.animation;
    if (activeRig(props.puppet))
      applied.unshift({ kind: puppetProgram.kind, strength: 1, sign: 1, ...timing });
    if (a) {
      const fps = timing.fps ?? 30,
        edge =
          Math.min(a.frames, Math.max(1, Math.floor((timing.duration * fps) / 2 + 1e-8))) / fps,
        cycle = a.frames / fps;
      const windows = [
        [a.inPreset, timing.elapsed, edge],
        [a.loopPreset, timing.elapsed % cycle, cycle],
        [a.outPreset, timing.elapsed - timing.duration + edge, edge],
        [
          a.comboPreset,
          timing.elapsed,
          Math.min((a.comboFrames ?? Infinity) / fps, timing.duration),
        ],
      ] as const;
      for (const [id, elapsed, duration] of windows) {
        const pack = id?.startsWith('motion:text:') || id?.startsWith('motion:clip:');
        if (!pack || elapsed < -1e-8 || elapsed >= duration - 1e-8) continue;
        const kind = contentLibrary().motions.find((m) => m.id === id)?.shaderKind;
        if (kind && knownProgramKind(kind))
          applied.push({ kind, strength: 1, sign: 1, elapsed: Math.max(0, elapsed), duration });
      }
    }
    if (!applied.length) return input;
    const gl = this.gl;
    const scale = activeRig(props.puppet)
      ? Math.min(1, 2048 / Math.max(timing.width, timing.height))
      : 1;
    const width = Math.max(1, Math.round(timing.width * scale));
    const height = Math.max(1, Math.round(timing.height * scale));
    this.pass.frameRate = timing.fps ?? 30;
    const previous = gl.getParameter(gl.FRAMEBUFFER_BINDING),
      viewport = gl.getParameter(gl.VIEWPORT) as Int32Array;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, width, height);
    try {
      let outputIndex = 0;
      for (const { kind, strength, elapsed, duration, sign } of applied) {
        this.pass.puppet = kind === puppetProgram.kind ? props.puppet : undefined;
        this.pass.effectSettings = kind === props.originalEffect ? props : undefined;
        if (!this.pass.ready(kind, elapsed / Math.max(duration, 0.000001), false, duration))
          continue;
        const output = this.output(outputIndex++ % 2, width, height);
        this.pass.transparentEdges =
          !!props.transparentEffectEdges && kind === props.originalEffect;
        this.pass.motionSign = sign;
        this.pass.bindSource(input);
        this.pass.apply(kind, elapsed / Math.max(duration, 0.000001), duration, strength);
        input = output;
      }
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, previous);
      gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    }
    return input;
  }
  dispose() {
    this.pass.dispose();
    this.gl.deleteFramebuffer(this.framebuffer);
    for (const texture of this.textures) this.gl.deleteTexture(texture);
  }
}
