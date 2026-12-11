// Translates one scripted effect definition into a RenderStage recipe:
//   translateDefinition(entry, {index, sceneInputs, frameCount}) ->
//     {passes, textures: [{group, timing}], analysis, adaptations}
// Unsupported host behaviour throws an UnsupportedError whose `reason` names it.
import path from 'node:path';
import { loadDefinition } from './definitions.mjs';
import { EffectRun, outputSize } from './effect-run.mjs';
import { StageGraph, Lowering } from './graph.mjs';
import { ir } from './values.mjs';
import { TRUE, unsupported } from './values.mjs';
import { matMember } from './host-mats.mjs';
import { construct, convert, int, swizzle } from './ir.mjs';
import { imageSize, videoInfo } from './media.mjs';
import { withDesktopChannelOrder } from './channel-order.mjs';
import { bodymovinDefinition, bodymovinGuid } from './ae-bodymovin.mjs';

// Nodes the original host implements itself, run by native kernels.
const hostNodes = new Map([[bodymovinGuid, bodymovinDefinition]]);

class TranslationContext {
  constructor({ index, sceneInputs, frameCount }) {
    this.index = index;
    this.sceneInputs = sceneInputs;
    this.graph = new StageGraph({ sceneInputs });
    this.groups = new Map();
    this.runs = 0;
    this.frameCounter = frameCount;
    this.vertexShaders = new Set();
  }
  effect(guid, { plugin } = {}) {
    const host = hostNodes.get(String(guid).toUpperCase());
    if (host) return new EffectRun(this, host);
    const entry = this.index.get(String(guid).toUpperCase());
    if (!entry) throw unsupported(`requires-effect:${String(guid).toUpperCase()}`);
    const definition = loadDefinition(entry);
    if (plugin && !definition.shader) return new EffectRun(this, { ...definition, plugin: true });
    return new EffectRun(this, definition);
  }
  frameCount(definition, index) {
    const group = definition.textures[index];
    if (!group || group.unsupported)
      throw unsupported(`unsupported-script:${group?.unsupported ?? 'missing-texture'}`);
    return group.video ? this.frameCounter(group.files[0]) : group.files.length;
  }
  /** Texture group of one media file outside any configuration (layout assets). */
  fileTexture(file, video) {
    const key = `file#${file}`;
    if (!this.groups.has(key)) {
      const group = { files: [file], video, name: path.basename(file) };
      this.groups.set(key, { definition: { conf: key, textures: [group] }, index: 0, group });
    }
    return { key, count: video ? this.frameCounter(file) : 1 };
  }
  groupKey(definition, index) {
    const key = `${definition.conf}#${index}`;
    if (!this.groups.has(key))
      this.groups.set(key, { definition, index, group: definition.textures[index] });
    return key;
  }
  /** Converts a script value bound as an input into a graph node. */
  filterNode(value, run) {
    switch (value?.kind) {
      case 'filter':
      case 'fboref':
      case 'mat':
        return value.node;
      case 'texframe':
        return {
          f: 'texture',
          group: this.groupKey(value.definition, value.index),
          frame: value.frame,
          count: this.frameCount(value.definition, value.index),
        };
      case 'object':
        if (['FilterData', 'cvMat', 'Object'].includes(value.name)) return { f: 'empty' };
        break;
      default:
    }
    throw unsupported(
      `unsupported-script:input-${value?.kind ?? 'none'}-${run.definition.name}`.slice(0, 120),
    );
  }
  personMask(source) {
    if (source.f !== 'scene') throw unsupported('requires-host-api:GetHuamnSegmanetGrayResult');
    const analysis =
      this.sceneInputs === 1
        ? 'source-person'
        : source.index === 1
          ? 'incoming-person'
          : 'outgoing-person';
    if (this.graph.analysis && this.graph.analysis !== analysis)
      throw unsupported('unsupported-script:two-segmentations');
    this.graph.analysis = analysis;
    return { f: 'person', source };
  }
  indexHostValue(container, index) {
    if (container.kind === 'texset') {
      const i = index.ir.op === 'const' ? index.ir.value : undefined;
      if (container.overrides?.[i]) return container.overrides[i];
      if (i === undefined || !container.definition.textures[i])
        throw unsupported('unsupported-script:texture-index');
      return { kind: 'texgroup', definition: container.definition, index: i };
    }
    if (container.kind === 'texgroup')
      return {
        kind: 'texframe',
        definition: container.definition,
        index: container.index,
        frame: index.ir,
      };
    // Pixel access only initialises small constant images (an all-zero "empty" input).
    if (container.kind === 'mat' || container.kind === 'matpart')
      return { kind: 'matpart', mat: container.mat ?? container };
    return undefined;
  }
  assignHostIndex(container, index, value) {
    const zero = value.kind === 'ir' && value.ir.op === 'const' && value.ir.value === 0;
    if (container.kind === 'matpart' && container.mat.node.f === 'empty' && zero) return value;
    throw unsupported('requires-host-api:cvMat-pixels');
  }
  memberHostValue(value, name) {
    if (value.kind === 'texgroup' && ['length', 'size'].includes(name))
      return {
        kind: 'method',
        call: () => ir(int(this.frameCount(value.definition, value.index))),
      };
    if (value.kind === 'mat' && (name === 'rows' || name === 'cols')) {
      const size = this.nodeSize(value.node);
      return ir(name === 'rows' ? size.h : size.w);
    }
    return matMember(value, name);
  }
  /** Pixel size of an image node: textures from their files, scenes at output size. */
  nodeSize(node) {
    if (node.f === 'scene' || node.f === 'person') return outputSize;
    if (node.f === 'stage') return node.stage.size;
    if (node.f === 'crop') return { w: swizzle(node.rect, 'z'), h: swizzle(node.rect, 'w') };
    if (node.f === 'channels') return this.nodeSize(node.sources[0].node);
    if (node.f === 'texture') {
      const { group } = this.groups.get(node.group);
      const size = group.video ? videoInfo(group.files[0]) : imageSize(group.files[0]);
      return { w: int(size.width), h: int(size.height) };
    }
    throw unsupported(`unsupported-script:size-of-${node.f}`);
  }
  assignHostMember(value, name, assigned) {
    if (value.kind === 'fboref' && name === 'depth_texture_num') return value;
    if (value.kind === 'mat' && name === 'crop' && assigned.kind === 'ir') {
      const size = this.nodeSize(value.node);
      const rect = convert(assigned.ir, 'vec4');
      const dims = construct('vec2', [convert(size.w, 'float'), convert(size.h, 'float')]);
      return { ...value, node: { f: 'crop', source: value.node, rect, dims } };
    }
    return undefined;
  }
}

/** Runs a scripted definition and lowers the resulting stage graph. */
export function translateDefinition(entry, options) {
  const context = new TranslationContext(options);
  const definition = loadDefinition(entry);
  if (!definition.program) throw unsupported('no-script');
  const functions = definition.program.functions;
  if (!functions.has('Running') && !functions.has('GetSequenceFrameSpecificIndex'))
    throw unsupported('unsupported-script:no-Running');
  const tuned = options.parameterBindings
    ? { ...definition, defaults: new Map([...definition.defaults, ...options.parameterBindings]) }
    : definition;
  const root = new EffectRun(context, tuned);
  context.root = root;
  const fg = { kind: 'filter', node: { f: 'scene', index: 0 } };
  const bg = { kind: 'filter', node: { f: 'scene', index: options.sceneInputs === 2 ? 1 : 0 } };
  const dst = { kind: 'filter', node: { f: 'output' } };
  root.run({ bg, fg, dst, size: outputSize, guard: TRUE });
  const lowering = new Lowering(context.graph, (key, timing) =>
    key === 'person-mask' ? { personMask: true } : { ...context.groups.get(key), timing },
  );
  const lowered = lowering.lower();
  const { passes, adapted } = withDesktopChannelOrder(lowered.passes);
  return {
    ...lowered,
    passes,
    ...(adapted ? { desktopChannelOrder: true } : {}),
    vertexShaders: [...context.vertexShaders],
    stagesRecorded: context.graph.stages.length,
  };
}
