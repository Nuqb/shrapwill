// Browser-side renderer for video-overlay-pack-test.mjs. Uses the production fragment
// wrapper (registry.fragmentSource) and the same texture unit layout as the preview host.
const width = 192;
const height = 108;
const vertex =
  '#version 300 es\nin vec2 position;out vec2 portUV;void main(){gl_Position=vec4(position,0.,1.);portUV=position*.5+.5;}';

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
  return shader;
}

function program(gl, fragment) {
  const result = gl.createProgram();
  gl.attachShader(result, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(result, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(result);
  if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(result));
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const location = gl.getAttribLocation(result, 'position');
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
  return result;
}

function upload(gl, unit, source) {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
  for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE);
  return texture;
}

function scene(hue) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, `hsl(${hue},70%,30%)`);
  gradient.addColorStop(1, `hsl(${hue + 40},70%,60%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  return canvas;
}

async function frame(urls, phase) {
  const image = new Image();
  image.src = urls[Math.min(urls.length - 1, Math.max(0, Math.floor(phase * urls.length)))];
  await image.decode();
  return image;
}

function pixels(gl) {
  const bytes = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  return bytes;
}

function scenePixels(canvas) {
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const flipped = new Uint8Array(data.length);
  for (let y = 0; y < height; y++)
    flipped.set(data.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
  return flipped;
}

function meanDifference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4)
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  return sum / ((a.length / 4) * 3);
}

async function draw(gl, compiled, recipe, phase) {
  for (const [index, urls] of recipe.frames.entries())
    upload(gl, recipe.sceneInputs + index, await frame(urls, phase));
  gl.useProgram(compiled);
  const uniform = (name) => gl.getUniformLocation(compiled, name);
  'ABCDEFGH'.split('').forEach((letter, unit) => gl.uniform1i(uniform('input' + letter), unit));
  gl.uniform1i(uniform('hostOriginal'), 0);
  gl.uniform1f(uniform('host_strength'), 1);
  gl.uniform1f(uniform('u_global_time'), phase * 2);
  gl.uniform1f(uniform('u_total_time'), 2);
  gl.uniform1f(uniform('u_frame_rate'), 25);
  gl.uniform2f(uniform('iResolution'), width, height);
  gl.uniform2f(uniform('originalResolution'), width, height);
  gl.viewport(0, 0, width, height);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
  return pixels(gl);
}

export async function renderRecipe(recipe) {
  const { fragmentSource } = await import('/src/features/preview/ported/registry.ts');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  const scenes = [scene(10), scene(210)];
  const failures = [];
  const diffs = [];
  try {
    const compiled = program(gl, fragmentSource(recipe.source));
    scenes.slice(0, recipe.sceneInputs).forEach((source, unit) => upload(gl, unit, source));
    const phases = recipe.sceneInputs === 2 ? [0, 0.25, 0.5, 0.75, 1] : [0.1, 0.3, 0.5, 0.7, 0.9];
    for (const phase of phases) {
      const output = await draw(gl, compiled, recipe, phase);
      diffs.push(
        scenes.map((source) => Number(meanDifference(output, scenePixels(source)).toFixed(2))),
      );
    }
    if (gl.getError()) failures.push('webgl error');
  } catch (error) {
    failures.push(String(error.message ?? error));
  }
  return { kind: recipe.kind, failures: [...failures, ...endpointFailures(recipe, diffs)], diffs };
}

function endpointFailures(recipe, diffs) {
  if (!diffs.length) return [];
  if (recipe.sceneInputs === 2) {
    const result = [];
    if (diffs[0][0] > 2) result.push('does not start on the outgoing scene');
    if (diffs.at(-1)[1] > 2) result.push('does not end on the incoming scene');
    return result;
  }
  return diffs.some(([outgoing]) => outgoing > 0.05) ? [] : ['overlay never visible'];
}
