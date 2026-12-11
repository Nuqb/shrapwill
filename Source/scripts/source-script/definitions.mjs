// Loads an effect definition (config, GLSL program, optional host script, textures) once.
import fs from 'node:fs';
import path from 'node:path';
import { decoded, read } from '../source-resources.mjs';
import { decodeScript } from './lexer.mjs';
import { parseScript } from './parser.mjs';
import { constant, float, int } from './ir.mjs';
import { unsupported } from './values.mjs';

const vectorParameter = /^vec[234]$/;

/** IR defaults of numeric configuration parameters; other kinds stay unbound. */
export function parameterDefaults(config) {
  const values = new Map();
  for (const parameter of config.PARAMS || []) {
    const value = parameter.DEFAULT;
    if (typeof value === 'number' && ['float', 'double'].includes(parameter.TYPE))
      values.set(parameter.NAME, float(value));
    else if (typeof value === 'number' && ['int', 'bool'].includes(parameter.TYPE))
      values.set(parameter.NAME, int(value));
    else if (typeof value === 'boolean') values.set(parameter.NAME, int(value ? 1 : 0));
    else if (
      Array.isArray(value) &&
      vectorParameter.test(parameter.TYPE) &&
      value.every((item) => typeof item === 'number')
    )
      values.set(parameter.NAME, constant(parameter.TYPE, value.map(Number)));
  }
  return values;
}

/** Text configuration parameters (file names and the like) by name. */
export function stringParameters(config) {
  const values = new Map();
  for (const parameter of config.PARAMS || [])
    if (parameter.TYPE === 'string' && typeof parameter.DEFAULT === 'string')
      values.set(parameter.NAME, { kind: 'string', v: parameter.DEFAULT });
  return values;
}

/** Image texture groups of a configuration: one file, or a `[N]` numbered sequence. */
export function textureGroups(config, directory) {
  return (config.TEXTURES || []).map((item) => {
    if (item.TYPE !== 'image') return { unsupported: `texture-type-${item.TYPE}` };
    const sequence = String(item.FILE).match(/\[(\d+)\]/);
    const count = sequence ? Number(sequence[1]) : 1;
    const files = Array.from({ length: count }, (_, index) =>
      path.join(
        directory,
        sequence ? item.FILE.replace(sequence[0], String(index).padStart(4, '0')) : item.FILE,
      ),
    );
    const video = /\.(mp4|mov|webm|avi|mkv)$/i.test(item.FILE);
    return { files, video, name: item.FILE };
  });
}

const cache = new Map();
/** Definition record {guid, name, config, shader, program, defaults, textures}. */
export function loadDefinition(entry) {
  if (cache.has(entry.conf)) return cache.get(entry.conf);
  const config = entry.config ?? JSON.parse(read(entry.conf));
  let program;
  if (entry.script) {
    try {
      program = parseScript(decodeScript(fs.readFileSync(entry.script, 'utf8')));
    } catch (error) {
      throw unsupported(
        error.reason?.startsWith('syntax')
          ? `unsupported-script:${error.reason}`
          : (error.reason ?? error.message),
      );
    }
  }
  const definition = {
    guid: entry.guid,
    name: config.NAME ?? path.basename(entry.directory),
    directory: entry.directory,
    conf: entry.conf,
    config,
    transition: entry.transition,
    shaderFile: entry.shader,
    shader: entry.shader
      ? { name: path.basename(entry.shader), source: decoded(entry.shader) }
      : undefined,
    vertex: entry.vertex,
    scriptFile: entry.script,
    program,
    defaults: parameterDefaults(config),
    strings: stringParameters(config),
    textures: textureGroups(config, entry.directory),
  };
  cache.set(entry.conf, definition);
  return definition;
}
