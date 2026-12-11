// Browser side of render-test.mjs: runs translated recipes through the production
// RenderGraph, fragment wrapper and texture timing at seven phases and measures the output.

// Output size; native comparisons render at their own size.
let width = 192;
let height = 108;
const vertex =
  '#version 300 es\nin vec2 position;out vec2 portUV;void main(){gl_Position=vec4(position,0.,1.);portUV=position*.5+.5;}';

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
  return shader;
}
function link(gl, fragment) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.bindAttribLocation(program, 0, 'position');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  return program;
}
function texture(gl, unit, source, { flip = true, wrap = gl.CLAMP_TO_EDGE } = {}) {
  const result = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, result);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
  for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, key, wrap);
  return result;
}
/** Transition scenes mirror past their edges in both production hosts; clip sources clamp. */
const sceneWrap = (gl, recipe) =>
  recipe.sceneInputs === 1 ? gl.CLAMP_TO_EDGE : gl.MIRRORED_REPEAT;
function scene(hue, shapes) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, `hsl(${hue},70%,30%)`);
  gradient.addColorStop(1, `hsl(${hue + 60},70%,65%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  context.fillStyle = `hsl(${hue + 180},80%,50%)`;
  for (let i = 0; i < shapes; i++) context.fillRect(20 + i * 40, 20 + (i % 2) * 40, 24, 24);
  return canvas;
}
/** A supplied bottom-up 192x192 mask (native comparisons) or a synthetic figure. */
function personMask(supplied) {
  if (supplied) {
    const bytes = Uint8ClampedArray.from(atob(supplied), (char) => char.charCodeAt(0));
    return new ImageData(bytes, 192, 192);
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.beginPath();
  context.ellipse(96, 110, 40, 70, 0, 0, Math.PI * 2);
  context.fill();
  return canvas;
}
async function image(url) {
  const result = new Image();
  result.src = url;
  await result.decode();
  return result;
}
/**
 * Loaded frame for a texture group with the production timing rules; video playback
 * frames are an even subset of the original frames.
 */
function frameIndex(timing, group, count, { phase, duration, fps }) {
  const clock = { progress: phase, duration, fps, resolution: [width, height] };
  if (group.format !== 'video' || !group.frameCount)
    return timing.textureFrame(group, count, clock);
  const index = timing.textureFrame(group, group.frameCount, clock);
  return timing.loadedFrame(index, group.frameCount, count);
}
function stats(gl) {
  const pixels = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  let sum = 0;
  let squares = 0;
  let alpha = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const value = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
    sum += value;
    squares += value * value;
    alpha += pixels[i + 3];
  }
  const count = pixels.length / 4;
  const mean = sum / count;
  return {
    pixels,
    mean,
    deviation: Math.sqrt(Math.max(0, squares / count - mean * mean)),
    alpha: alpha / count,
  };
}
const difference = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4)
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  return sum / ((a.length / 4) * 3);
};

async function loadGroups(recipe) {
  const groups = [];
  for (const group of recipe.textures) {
    if (group.format === 'person-mask')
      groups.push({ group, frames: [personMask(recipe.personMask)], flip: false });
    else groups.push({ group, frames: await Promise.all(group.urls.map(image)), flip: true });
  }
  return groups;
}

function drawer(gl, programs, uniforms) {
  return (body, final, flips) => {
    const key = body + flips.join();
    if (!programs.has(key))
      programs.set(key, link(gl, uniforms.fragmentSource(body, false, flips)));
    const program = programs.get(key);
    gl.useProgram(program);
    const location = (name) => gl.getUniformLocation(program, name);
    'ABCDEFGH'.split('').forEach((letter, i) => gl.uniform1i(location('input' + letter), 2 + i));
    // Unit 0 holds RenderGraph's current target; sample an unused unit instead.
    gl.uniform1i(location('hostOriginal'), 10);
    gl.uniform1f(location('host_strength'), 1);
    gl.uniform1f(location('u_global_time'), uniforms.time);
    gl.uniform1f(location('u_total_time'), uniforms.duration);
    gl.uniform1f(location('u_frame_rate'), uniforms.fps);
    gl.uniform2f(location('host_eye'), 0.5, 0.5);
    const viewport = gl.getParameter(gl.VIEWPORT);
    gl.uniform2f(location('iResolution'), viewport[2], viewport[3]);
    gl.uniform2f(location('originalResolution'), width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    const error = gl.getError();
    if (error)
      uniforms.errors.add(`0x${error.toString(16)} in stage ${final ? 'final' : 'intermediate'}`);
  };
}

function context() {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw Error('harness: no WebGL2 context available');
  gl.getExtension('EXT_color_buffer_float');
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  const quad = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
  gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return gl;
}

/** Scene textures: raw top-down RGBA (native comparison) or generated patterns. */
function sceneTextures(gl, recipe) {
  // Clip sources stay top-down; RenderGraph flips input 0 for single-input recipes.
  const flip = recipe.sceneInputs !== 1;
  if (!recipe.scenes)
    return [scene(20, 4), scene(210, 2)].map((source, unit) =>
      texture(gl, 2 + unit, source, { flip, wrap: sceneWrap(gl, recipe) }),
    );
  return recipe.scenes.map((pixels, unit) => {
    const result = gl.createTexture();
    gl.activeTexture(gl.TEXTURE2 + unit);
    gl.bindTexture(gl.TEXTURE_2D, result);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
    const data = Uint8Array.from(pixels);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
    for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, key, sceneWrap(gl, recipe));
    return result;
  });
}

/** Draws one phase and returns its pixels and statistics. */
function renderPhase(gl, { recipe, scenes, groups, graph, programs, uniforms, timing }, phase) {
  uniforms.time = phase * uniforms.duration;
  // Like the preview host, bind the scenes again each frame (stages rebind units).
  scenes.forEach((sceneTexture, unit) => {
    gl.activeTexture(gl.TEXTURE2 + unit);
    gl.bindTexture(gl.TEXTURE_2D, sceneTexture);
  });
  groups.forEach(({ group, frames, flip }, i) => {
    const frame = frames[frameIndex(timing, group, frames.length, { phase, ...uniforms })];
    texture(gl, 2 + recipe.sceneInputs + i, frame, { flip });
  });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, width, height);
  graph.run(recipe, drawer(gl, programs, uniforms), phase);
  return stats(gl);
}

function failuresOf(recipe, phases, outputs, errors) {
  const failures = [];
  if (errors.size) failures.push(`webgl error ${[...errors].join(', ')}`);
  if (phases.every((phase) => phase.deviation < 0.5 || phase.alpha < 1))
    failures.push('blank output');
  const change = Math.max(...outputs.slice(1).map((pixels, i) => difference(pixels, outputs[i])));
  if (recipe.timeDependent && change < 0.05) failures.push('no temporal change');
  return { failures, change: +change.toFixed(2) };
}

export async function renderRecipe(recipe) {
  const { fragmentSource } = await import('/src/features/preview/ported/registry.ts');
  const { RenderGraph } = await import('/src/features/preview/ported/RenderGraph.ts');
  const timing = await import('/src/features/preview/ported/TextureTiming.ts');
  [width, height] = recipe.size ?? [192, 108];
  const gl = context();
  const result = { kind: recipe.kind, failures: [], phases: [] };
  try {
    texture(gl, 10, document.createElement('canvas'));
    const uniforms = {
      fragmentSource,
      duration: recipe.timing?.duration ?? 2,
      fps: recipe.timing?.fps ?? 25,
      time: 0,
      errors: new Set(),
    };
    const state = {
      recipe,
      scenes: sceneTextures(gl, recipe),
      groups: await loadGroups(recipe),
      graph: new RenderGraph(gl),
      programs: new Map(),
      uniforms,
      timing,
    };
    const outputs = [];
    const round = (value) => +value.toFixed(1);
    for (let step = 0; step <= 6; step++) {
      const measured = renderPhase(gl, state, step / 6);
      outputs.push(measured.pixels);
      result.phases.push({
        mean: round(measured.mean),
        deviation: round(measured.deviation),
        alpha: round(measured.alpha),
      });
    }
    const error = gl.getError();
    if (error) uniforms.errors.add(`0x${error.toString(16)}`);
    Object.assign(result, failuresOf(recipe, result.phases, outputs, uniforms.errors));
    if (recipe.scenes) result.outputs = outputs.map((pixels) => Array.from(pixels));
  } catch (error) {
    result.failures.push(String(error.message ?? error).slice(0, 400));
  } finally {
    // Browsers cap live WebGL contexts; release this one instead of waiting for GC.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return result;
}
