// Stage graph recorded while a host script runs, and its lowering to RenderStage[]:
// scene inputs 0/1, imported textures 2.., earlier stages -1, -2, ...
import { deferGlobalInitializers } from '../source-resources.mjs';
import { emitDefines } from './glsl.mjs';
import { unsupported } from './values.mjs';
import { fitSize } from './sizes.mjs';
import { fitFrameTiming } from './sequence-timing.mjs';

export const limits = { stages: 32, inputs: 8, bytes: 256 * 1024 * 1024 };
export const copyBody = 'vec4 FUNCNAME(vec2 tc){return INPUT1(tc);}';
const selectBody = 'vec4 FUNCNAME(vec2 tc){return param_shr_select?INPUT1(tc):INPUT2(tc);}';
const emptyBody = 'vec4 FUNCNAME(vec2 tc){return vec4(0.0);}';
// Image crops use top-left pixel rectangles (x, y, w, h); samplers are bottom-up.
const cropBody =
  'vec4 FUNCNAME(vec2 tc){vec4 r=param_shr_rect;vec2 d=param_shr_dims;return INPUT1(vec2(r.x+tc.x*r.z,d.y-r.y-r.w+tc.y*r.w)/d);}';
const personBody = 'vec4 FUNCNAME(vec2 tc){float m=INPUT1(tc).a;return vec4(m);}';

export class StageGraph {
  constructor({ sceneInputs }) {
    this.sceneInputs = sceneInputs;
    this.stages = [];
    this.output = undefined;
    this.analysis = undefined;
  }
  addStage(stage) {
    if (this.stages.length > 8 * limits.stages)
      throw unsupported('unsupported-script:too-many-stages');
    this.stages.push(stage);
    return { f: 'stage', stage };
  }
}

function channelsPass(sources, references) {
  const unique = [...new Set(references)];
  const lanes = sources.map(
    ({ channel }, i) => `INPUT${unique.indexOf(references[i]) + 1}(tc)[${channel}]`,
  );
  return { body: `vec4 FUNCNAME(vec2 tc){return vec4(${lanes.join(',')});}`, inputs: unique };
}

/**
 * A local variable named `texture` hides the sampling built-in the INPUTn host macros
 * expand to (desktop GLSL accepted it with texture2D). It is renamed; calls are kept.
 */
function renameShadowedBuiltins(body) {
  if (!/\b(?:vec[234]|float|int|bool)\s+texture\b/.test(body)) return body;
  return body.replace(/\btexture\b(?!\s*\()/g, 'shr_texture');
}

/** Lowers the recorded graph into passes and texture groups for the recipe. */
export class Lowering {
  constructor(graph, textureSource) {
    this.graph = graph;
    this.textureSource = textureSource; // (groupKey, timing) -> recipe texture group
    this.passes = [];
    this.passKeys = new Map();
    this.indices = new Map();
    this.textures = [];
    this.textureKeys = new Map();
  }
  reference(node) {
    if (node.f === 'scene') return node.index;
    if (node.f === 'texture') return this.texture(node);
    if (node.f === 'output') throw unsupported('unsupported-script:reads-output');
    const key = node.f === 'stage' ? node.stage : node;
    if (this.indices.has(key)) return this.indices.get(key);
    const reference = this.push(this.pass(node));
    this.indices.set(key, reference);
    return reference;
  }
  pass(node) {
    switch (node.f) {
      case 'stage':
        return this.stagePass(node.stage);
      case 'sel':
        return this.selectPass(node);
      case 'empty':
        return { body: emptyBody, inputs: [] };
      case 'person':
        return {
          body: personBody,
          inputs: [
            this.texture({
              group: 'person-mask',
              frame: { op: 'const', type: 'int', value: 0 },
              count: 1,
            }),
          ],
        };
      case 'crop': {
        const { defines, helpers } = emitDefines(
          new Map([
            ['shr_rect', node.rect],
            ['shr_dims', node.dims],
          ]),
        );
        return {
          body: `${defines}\n${helpers}\n${cropBody}`,
          inputs: [this.reference(node.source)],
        };
      }
      case 'channels':
        return channelsPass(
          node.sources,
          node.sources.map((source) => this.reference(source.node)),
        );
      default:
        throw unsupported(`unsupported-script:filter-${node.f}`);
    }
  }
  /** Adds a pass, reusing an identical earlier one. */
  push(pass) {
    const key = JSON.stringify(pass);
    if (this.passKeys.has(key)) return this.passKeys.get(key);
    this.passes.push(pass);
    if (this.passes.length > limits.stages)
      throw unsupported('unsupported-script:more-than-32-stages');
    const reference = -this.passes.length;
    this.passKeys.set(key, reference);
    return reference;
  }
  texture(node) {
    const timing = fitFrameTiming(node.frame, node.count);
    const key = `${node.group}|${JSON.stringify(timing)}`;
    if (!this.textureKeys.has(key)) {
      this.textures.push(this.textureSource(node.group, timing));
      this.textureKeys.set(key, 2 + this.textures.length - 1);
      if (this.graph.sceneInputs + this.textures.length > limits.inputs)
        throw unsupported('unsupported-script:more-than-8-inputs');
    }
    return this.textureKeys.get(key);
  }
  inputs(nodes) {
    if (nodes.length > limits.inputs)
      throw unsupported('unsupported-script:more-than-8-stage-inputs');
    return nodes.map((node) => this.reference(node ?? { f: 'empty' }));
  }
  stagePass(stage) {
    const inputs = this.inputs(stage.inputs);
    const { defines, helpers } = emitDefines(stage.values);
    const body = renameShadowedBuiltins(deferGlobalInitializers(stage.shader.source).body);
    return { body: `${defines}\n${helpers}\n${body}`, inputs, ...fitSize(stage.size) };
  }
  selectPass(node) {
    const inputs = this.inputs([node.a, node.b]);
    const { defines, helpers } = emitDefines(new Map([['shr_select', node.c]]));
    return { body: `${defines}\n${helpers}\n${selectBody}`, inputs };
  }
  /** The last pass must render the output at full size; otherwise a copy pass is added. */
  lower() {
    const output = this.graph.output;
    if (!output) throw unsupported('unsupported-script:no-output');
    const reference = this.reference(output);
    const last = this.passes.at(-1);
    const final =
      reference === -this.passes.length &&
      last &&
      last.scale === undefined &&
      last.size === undefined;
    if (!final) {
      this.passes.push({ body: copyBody, inputs: [reference] });
      if (this.passes.length > limits.stages)
        throw unsupported('unsupported-script:more-than-32-stages');
    }
    checkMemory(this.passes);
    return { passes: this.passes, textures: this.textures, analysis: this.graph.analysis };
  }
}

/** Matches RenderGraph's frame-storage limit at 1920x1080 output. */
function checkMemory(passes) {
  const [width, height] = [1920, 1080];
  const bytes = passes.reduce((sum, pass, index) => {
    let [w, h] = [width, height];
    if (index < passes.length - 1 && pass.size) [w, h] = pass.size;
    else if (index < passes.length - 1 && pass.scale)
      [w, h] = [Math.floor(width * pass.scale), Math.floor(height * pass.scale)];
    return sum + w * h * (pass.format === 'rgba16f' ? 8 : 4);
  }, 0);
  if (bytes > limits.bytes) throw unsupported('unsupported-script:stage-memory');
}
