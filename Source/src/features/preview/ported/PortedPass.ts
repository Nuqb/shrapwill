import type { Properties } from '../../../types';
import { puppetProgram, bindPuppet } from '../../puppet/shader';
import { fragmentSource, portedShader, type OriginalProgram } from './registry';
import { motionVariant } from './effectCapabilities';
import { TextureInputs } from './TextureInputs';
import { RenderGraph } from './RenderGraph';
import { SceneAnalysis, type AnalysisBackend } from './SceneAnalysis';
import { animationValues } from './AnimationCurves';
import { letterboxHeight } from '../letterbox';
import letterbox from './letterbox.json' with { type: 'json' };

type Orientation = { output: boolean; inputs: boolean[] };
/** A program whose compile and link were issued but whose result was not asked for yet. */
type Pending = { program: WebGLProgram; vertex: WebGLShader; fragment: WebGLShader };

const vertexSource = `#version 300 es
in vec2 position;out vec2 portUV;
void main(){gl_Position=vec4(position,0.,1.);portUV=position*.5+.5;}`;

/** Issues compile and link without reading their status, which would wait for the GPU. */
function startProgram(gl: WebGL2RenderingContext, body: string, orientation: Orientation): Pending {
  const shader = (type: number, source: string) => {
    const result = gl.createShader(type)!;
    gl.shaderSource(result, source);
    gl.compileShader(result);
    return result;
  };
  const vertex = shader(gl.VERTEX_SHADER, vertexSource);
  const fragment = shader(
    gl.FRAGMENT_SHADER,
    fragmentSource(body, orientation.output, orientation.inputs),
  );
  const program = gl.createProgram()!;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  return { program, vertex, fragment };
}
/** Reads the link result (waiting if it is not done) and frees the shader objects. */
function finishProgram(gl: WebGL2RenderingContext, { program, vertex, fragment }: Pending) {
  try {
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
    const log =
      gl.getShaderInfoLog(fragment) || gl.getShaderInfoLog(vertex) || gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw Error(`Original shader failed: ${log || 'link failed'}`);
  } finally {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
  }
}
export class PortedPass {
  puppet?: Properties['puppet'];
  effectSettings?: Properties;
  transparentEdges = false;
  motionSign = 1;
  frameRate = 30;
  private changed: () => void;
  /** Clip texture of single-input recipes (bound by `bindSource`). */
  private source: WebGLTexture | null = null;
  private strength = 1;
  private curves: number[] = [];
  private programs = new Map<string, WebGLProgram>();
  /** Programs still compiling on the GPU; see `programsReady`. */
  private pending = new Map<string, Pending>();
  private failures = new Map<string, Error>();
  private parallel: unknown;
  private poll = 0;
  private textures: WebGLTexture[];
  private sizes = ['', ''];
  private vao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;
  private inputs: TextureInputs;
  private graph: RenderGraph;
  private originalSize = [1, 1];
  private analysis: SceneAnalysis;
  constructor(
    private gl: WebGL2RenderingContext,
    changed: () => void = () => {},
    sampleVideos = false,
    backend?: AnalysisBackend,
  ) {
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.changed = changed;
    this.inputs = new TextureInputs(gl, changed, sampleVideos);
    this.analysis = new SceneAnalysis(
      gl,
      changed,
      sampleVideos ? async () => ({ eye: [0.5, 0.5], width: 0, height: 0 }) : backend,
    );
    this.graph = new RenderGraph(gl);
    this.textures = [gl.createTexture()!, gl.createTexture()!];
    this.vao = gl.createVertexArray()!;
    this.buffer = gl.createBuffer()!;
  }
  private recipe(kind: string) {
    const base = kind === puppetProgram.kind ? puppetProgram : portedShader(kind);
    if (!base) return undefined;
    const settings = this.effectSettings;
    const enabled =
      !!settings?.transparentEffectEdges ||
      (!!settings?.effectDirection && settings.effectDirection !== 'original');
    const source = motionVariant(base, enabled);
    return { source, key: source === base ? kind : kind + '/motion' };
  }
  ready(kind: string, progress = 0, exact = true, duration = 1) {
    const recipe = this.recipe(kind);
    if (!recipe) return false;
    const { source, key } = recipe;
    const programs = this.programsReady(key, source);
    return this.inputs.ready(source, this.clock(progress, duration), exact) && programs;
  }
  /** Every GPU program a recipe draws with, keyed as `compiled` caches them. */
  private specs(kind: string, source: OriginalProgram) {
    if (!source.passes?.length) {
      const sourceOrientation = source.sceneInputs === 1;
      const orientation = { output: sourceOrientation, inputs: [sourceOrientation] };
      return [{ key: kind, body: source.preamble + '\n' + source.body, orientation }];
    }
    return source.passes.map((stage, index) => ({
      key: kind + '/' + index,
      body: stage.body,
      orientation: {
        output: index === source.passes!.length - 1 && source.sceneInputs === 1,
        inputs: stage.inputs.map((input) => input === 0 && source.sceneInputs === 1),
      },
    }));
  }
  /**
   * Starts compiling a recipe's programs and reports whether they are all linked. Large
   * recipes take seconds to compile; asking for the result early would stall the editor,
   * so until the GPU finishes the caller draws without the recipe and is told to redraw.
   * Without parallel compilation the result is read when the recipe is first drawn.
   */
  private programsReady(kind: string, source: OriginalProgram) {
    if (!this.parallel) return true;
    let ready = true;
    for (const { key, body, orientation } of this.specs(kind, source)) {
      if (this.programs.has(key) || this.failures.has(key)) continue;
      let pending = this.pending.get(key);
      if (!pending) {
        pending = startProgram(this.gl, body, orientation);
        this.pending.set(key, pending);
      }
      // COMPLETION_STATUS_KHR from KHR_parallel_shader_compile; it never waits.
      if (!this.gl.getProgramParameter(pending.program, 0x91b1)) {
        ready = false;
        continue;
      }
      this.pending.delete(key);
      try {
        this.store(key, finishProgram(this.gl, pending));
      } catch (error) {
        this.failures.set(key, error as Error);
      }
    }
    if (!ready) this.watch();
    return ready;
  }
  /** Asks for a redraw shortly, while programs are still compiling. */
  private watch() {
    if (this.poll) return;
    this.poll = window.setTimeout(() => {
      this.poll = 0;
      this.changed();
    }, 50);
  }
  private clock(progress: number, duration: number) {
    const viewport = this.gl.getParameter(this.gl.VIEWPORT) as Int32Array;
    return {
      progress,
      duration,
      fps: this.frameRate,
      effectSpeed: this.effectSettings?.effectSpeed ?? -1,
      resolution: [viewport[2], viewport[3]] as const,
    };
  }
  bindSource(texture: WebGLTexture) {
    this.source = texture;
    this.gl.activeTexture(this.gl.TEXTURE2);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
  }
  capture(slot: number, width: number, height: number) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2 + slot);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[slot]);
    const size = `${width}/${height}`;
    if (this.sizes[slot] !== size) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, width, height, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
      for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
      // Transition motion crosses the scene boundary. Clamping here stretches
      // one edge across the frame and can hold it there for many frames.
      for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, key, gl.MIRRORED_REPEAT);
      this.sizes[slot] = size;
    }
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
  }
  private compiled(key: string, body: string, orientation: Orientation) {
    const failure = this.failures.get(key);
    if (failure) throw failure;
    let compiled = this.programs.get(key);
    if (!compiled) {
      const pending = this.pending.get(key) ?? startProgram(this.gl, body, orientation);
      this.pending.delete(key);
      compiled = finishProgram(this.gl, pending);
    }
    this.store(key, compiled);
    return compiled;
  }
  /** Keeps the 32 most recently used programs. */
  private store(key: string, compiled: WebGLProgram) {
    this.programs.delete(key);
    if (this.programs.size >= 32) {
      const first = this.programs.keys().next().value!;
      this.gl.deleteProgram(this.programs.get(first)!);
      this.programs.delete(first);
    }
    this.programs.set(key, compiled);
  }
  /** Scene textures as the recipe sees them: the clip for single-input recipes. */
  private scenes(source: OriginalProgram) {
    return source.sceneInputs === 1 && this.source ? [this.source, this.source] : this.textures;
  }
  prepare(kind: string, progress: number) {
    const source = portedShader(kind),
      viewport = this.gl.getParameter(this.gl.VIEWPORT) as Int32Array;
    return (
      !source ||
      this.analysis.prepare(source, this.scenes(source), progress, [viewport[2], viewport[3]])
    );
  }
  apply(kind: string, progress: number, duration: number, strength = 1) {
    this.strength = strength;
    this.gl.activeTexture(this.gl.TEXTURE2);
    const original = this.gl.getParameter(this.gl.TEXTURE_BINDING_2D) as WebGLTexture;
    this.gl.activeTexture(this.gl.TEXTURE10);
    this.gl.bindTexture(this.gl.TEXTURE_2D, original);
    const recipe = this.recipe(kind);
    if (!recipe) throw Error('No original shader for ' + kind);
    const { source, key } = recipe;
    this.curves = source.curves ? animationValues(source.curves, progress) : [];
    const clock = this.clock(progress, duration);
    if (!this.inputs.ready(source, clock, false))
      throw Error('Original textures are still loading for ' + source.name);
    this.inputs.bind(source, clock);
    this.prepare(kind, progress);
    this.analysis.bind(source);
    const viewport = this.gl.getParameter(this.gl.VIEWPORT) as Int32Array;
    this.originalSize = [viewport[2], viewport[3]];
    if (source.passes?.length) {
      let index = 0;
      this.graph.run(
        source,
        (body, final, flips) => {
          const compiled = this.compiled(key + '/' + index++, body, {
            output: final && source.sceneInputs === 1,
            inputs: flips,
          });
          this.draw(compiled, progress, duration, final);
        },
        progress,
      );
    } else {
      const sourceOrientation = source.sceneInputs === 1;
      const compiled = this.compiled(key, source.preamble + '\n' + source.body, {
        output: sourceOrientation,
        inputs: [sourceOrientation],
      });
      this.draw(compiled, progress, duration);
    }
  }
  private draw(compiled: WebGLProgram, progress: number, duration: number, final = true) {
    const gl = this.gl;
    const previous = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram;
    gl.useProgram(compiled);
    if (this.puppet)
      bindPuppet(gl, compiled, this.puppet, {
        time: progress * duration,
        aspect: this.originalSize[0] / this.originalSize[1],
      });
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const location = gl.getAttribLocation(compiled, 'position');
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
    const fx = this.effectSettings;
    const knobs = gl.getUniformLocation(compiled, 'hostKnobs[0]');
    if (knobs) {
      const values = Array.from({ length: 8 }, (_, i) => fx?.effectKnobs?.[i] ?? -1e20);
      if (fx?.originalEffect === letterbox.kind) {
        const span = Math.round(duration * this.frameRate);
        values[0] = letterboxHeight(fx, Math.round(progress * span), span, this.frameRate);
      }
      gl.uniform1fv(knobs, values);
    }
    gl.uniform1f(gl.getUniformLocation(compiled, 'hostSpeed'), fx?.effectSpeed ?? -1);
    gl.uniform1f(gl.getUniformLocation(compiled, 'hostPower'), fx?.effectPower ?? -1);
    gl.uniform1f(gl.getUniformLocation(compiled, 'hostGradual'), fx?.effectGradual ?? -1);
    gl.uniform1i(gl.getUniformLocation(compiled, 'hostRGB'), Number(!!fx?.effectRgb));
    gl.uniform1i(gl.getUniformLocation(compiled, 'hostBlur'), Number(!!fx?.effectBlur));
    const mask = final && fx?.effectMask;
    gl.uniform1i(
      gl.getUniformLocation(compiled, 'effectMaskMode'),
      mask ? (mask.shape === 'ellipse' ? 1 : 2) * (mask.invert ? -1 : 1) : 0,
    );
    if (mask) {
      gl.uniform2f(gl.getUniformLocation(compiled, 'effectMaskCenter'), mask.x, mask.y);
      gl.uniform2f(gl.getUniformLocation(compiled, 'effectMaskSize'), mask.width, mask.height);
    }
    this.uniforms(compiled, progress, duration, final ? this.strength : 1);
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.enable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.useProgram(previous);
  }
  private uniforms(compiled: WebGLProgram, progress: number, duration: number, strength: number) {
    const gl = this.gl;
    gl.uniform1i(
      gl.getUniformLocation(compiled, 'hostTransparentEdges'),
      Number(this.transparentEdges),
    );
    gl.uniform1f(gl.getUniformLocation(compiled, 'hostMotionSign'), this.motionSign);
    gl.uniform1i(gl.getUniformLocation(compiled, 'hostOriginal'), 10);
    gl.uniform1f(gl.getUniformLocation(compiled, 'host_strength'), strength);
    gl.uniform1i(gl.getUniformLocation(compiled, 'inputA'), 2);
    gl.uniform1i(gl.getUniformLocation(compiled, 'inputB'), 3);
    for (const [index, name] of [
      'inputC',
      'inputD',
      'inputE',
      'inputF',
      'inputG',
      'inputH',
    ].entries())
      gl.uniform1i(gl.getUniformLocation(compiled, name), 4 + index);
    gl.uniform1f(gl.getUniformLocation(compiled, 'u_global_time'), progress * duration);
    gl.uniform1f(gl.getUniformLocation(compiled, 'u_total_time'), duration);
    gl.uniform1f(gl.getUniformLocation(compiled, 'u_frame_rate'), this.frameRate);
    gl.uniform2f(
      gl.getUniformLocation(compiled, 'host_eye'),
      this.analysis.eye[0],
      this.analysis.eye[1],
    );
    this.curves.forEach((value, i) =>
      gl.uniform1f(gl.getUniformLocation(compiled, 'host_curve' + (i + 1)), value),
    );
    const viewport = gl.getParameter(gl.VIEWPORT) as Int32Array;
    gl.uniform2f(gl.getUniformLocation(compiled, 'iResolution'), viewport[2], viewport[3]);
    gl.uniform2f(
      gl.getUniformLocation(compiled, 'originalResolution'),
      this.originalSize[0],
      this.originalSize[1],
    );
  }
  dispose() {
    this.inputs.dispose();
    this.graph.dispose();
    this.analysis.dispose();
    for (const program of this.programs.values()) this.gl.deleteProgram(program);
    for (const { program, vertex, fragment } of this.pending.values()) {
      this.gl.deleteProgram(program);
      this.gl.deleteShader(vertex);
      this.gl.deleteShader(fragment);
    }
    this.pending.clear();
    window.clearTimeout(this.poll);
    for (const texture of this.textures) this.gl.deleteTexture(texture);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.buffer);
  }
}
