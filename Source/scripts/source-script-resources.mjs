// Inputs to the offline script compiler: scripts, bundled kernel effects that
// scripts reference by GUID, configured parameters and texture groups.
import fs from 'node:fs';
import path from 'node:path';
import { installation, files, decoded, read } from './source-resources.mjs';
import { fail, parse } from './source-script-parser.mjs';
import { constant, symbol } from './source-script-values.mjs';

// Kernels that some original shaders sample through TransTc for their bounds test.
export const TRANS_TC = '#ifndef TransTc\n#define TransTc(p) vec2((p).x,1.0-(p).y)\n#endif\n';
// Parameters every renderer supplies to every stage.
export const HOST_PARAMS = {
  global_time: () => symbol('u_global_time'),
  current_pos: () => symbol('u_global_time'),
  total_time: () => symbol('u_total_time'),
  total_len: () => symbol('u_total_time'),
  frame_rate: () => symbol('u_frame_rate', 'float', { n: 30 }),
};

let kernelIndex;
/** Bundled effects addressable as GLEffect("GUID"), keyed by upper-case GUID. */
export function kernels() {
  if (kernelIndex) return kernelIndex;
  kernelIndex = new Map();
  const root = path.join(installation, 'resources/wfx_effect/nle_default');
  const folders = [
    ...fs.readdirSync(path.join(root, 'BaseFilter')).map((d) => path.join(root, 'BaseFilter', d)),
    ...fs.readdirSync(root).map((d) => path.join(root, d)),
  ].filter((d) => fs.statSync(d).isDirectory() && path.basename(d) !== 'BaseFilter');
  for (const directory of folders) {
    const all = files(directory);
    const conf = all.find((f) => f.endsWith('.conf'));
    if (!conf) continue;
    let config;
    try {
      config = JSON.parse(read(conf));
    } catch {
      continue;
    }
    if (!config.GUID) continue;
    const frag = all.find(
      (f) => path.basename(f).toLowerCase() === String(config.OPENGL ?? '').toLowerCase(),
    );
    const script = all.find((f) => f.endsWith('.effect'));
    kernelIndex.set(config.GUID.toUpperCase(), {
      name: config.NAME,
      directory,
      config,
      frag,
      script,
    });
  }
  return kernelIndex;
}

/** Script text; some packages store scripts as base64 text. */
export function scriptText(file) {
  const text = read(file);
  if (/^[\w+/=\s]+$/.test(text)) {
    const candidate = Buffer.from(text.replace(/\s/g, ''), 'base64').toString('utf8');
    if (/^[\t\n\r\x20-\x7e -￿]*$/.test(candidate)) return candidate.replace(/\r\n?/g, '\n');
  }
  return decoded(file);
}

const programs = new Map();
export function program(text) {
  if (!programs.has(text)) programs.set(text, parse(text));
  return programs.get(text);
}

/** Highest INPUTn the shader samples. */
export function sampledInputs(body) {
  const code = body.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  const numbered = [...code.matchAll(/\bINPUT(\d+)\s*\(/g)].map((m) => Number(m[1]));
  return Math.max(/\bINPUT\s*\(/.test(code) ? 1 : 0, ...numbered);
}

export function configDefault(param) {
  const type = param.TYPE === 'double' ? 'float' : param.TYPE;
  const value = param.DEFAULT;
  if (Array.isArray(value) && /^vec[234]$/.test(type))
    return { v: constant(value.map(Number), type), type };
  if (typeof value === 'boolean') return { v: constant(value, 'bool'), type: 'bool' };
  if (typeof value !== 'number') return undefined;
  if (type === 'int') return { v: constant(Math.trunc(value), 'int'), type: 'int' };
  if (type === 'bool') return { v: constant(Boolean(value), 'bool'), type: 'bool' };
  return { v: constant(value, 'float'), type: 'float' };
}

export const normalType = (type) =>
  type === 'double'
    ? 'float'
    : ['uint', 'long', 'short', 'char', 'size_t', 'unsigned'].includes(type)
      ? 'int'
      : type;

export function textureGroups(config) {
  return (config.TEXTURES ?? []).map((item) => {
    const file = String(item.FILE ?? '');
    // Movie files listed as images need a video texture path the stages do not provide.
    if (/\.(mp4|mov|webm|avi|mkv)$/i.test(file)) fail('video-texture');
    const match = file.match(/\[(\d+)\]/);
    return { count: match ? Number(match[1]) : 1 };
  });
}
