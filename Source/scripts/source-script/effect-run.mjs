// One running effect: its parameter values, bound inputs, FBO slots and host script.
// Host API calls are resolved by name through host-api.mjs.
import { Interpreter } from './interpreter.mjs';
import { binary, call, construct, convert, float, int, isConstant, uniform } from './ir.mjs';
import { and, ir, merge, TRUE, unsupported, voidValue } from './values.mjs';
import { hostApi } from './host-api.mjs';
import { nativeKernels } from './native-kernels.mjs';

const timeNames = new Set(['global_time', 'total_time', 'total_len', 'current_pos', 'frame_rate']);
const outputWidth = convert(swizzleResolution('x'), 'int');
const outputHeight = convert(swizzleResolution('y'), 'int');
function swizzleResolution(axis) {
  return {
    op: 'swz',
    a: uniform('originalResolution', 'vec2'),
    comps: [axis === 'x' ? 0 : 1],
    type: 'float',
  };
}
export const outputSize = { w: outputWidth, h: outputHeight };
// The installed person segmentation plugin; its result comes from Shrapwill's scene analysis.
export const humanSegmentationGuid = '2193B116-1AD4-49F4-84A1-FFA3CB983A94';

/** Merges two filter nodes under a condition. */
export function mergeNode(condition, a, b) {
  if (!b || a === b) return a;
  if (!a) return b;
  return merge(condition, { kind: 'filter', node: a }, { kind: 'filter', node: b }).node;
}

export class EffectRun {
  constructor(context, definition) {
    this.context = context;
    this.definition = definition;
    this.values = new Map(definition.defaults); // PREFIX/uniform values
    this.prefixes = new Map(definition.strings); // non-numeric PREFIX/SET_PREFIX values
    this.inputs = [];
    this.fbos = new Map();
    this.last = undefined;
    this.guard = TRUE;
    this.size = outputSize;
    this.initialized = false;
    this.overrides = new Set(['Running', 'Prepare']);
    this.interpreter = definition.program ? new Interpreter(definition.program, this) : undefined;
  }
  get graph() {
    return this.context.graph;
  }

  /** Runs the effect for (bg, fg) -> dst at `size` under the caller's condition. */
  run({ bg, fg, dst, size, guard }) {
    if (++this.context.runs > 256) throw unsupported('unsupported-script:too-many-effect-runs');
    const before = this.last;
    this.guard = guard;
    this.size = size;
    const args = [bg, fg, dst, ir(size.w), ir(size.h), ir(binary('*', size.w, int(4)))];
    const native = nativeKernels.get(this.definition.guid);
    if (native) {
      const node = native(this, { bg, fg });
      if (dst?.kind === 'filter' && dst.node.f === 'output')
        this.graph.output = mergeNode(guard, node, this.graph.output);
      this.last = node;
    } else if (this.interpreter?.hasFunction('Running')) {
      this.initialize();
      this.interpreter.callFunction('Running', args);
    } else {
      if (this.interpreter) this.initialize();
      this.baseRunning(args, guard);
    }
    this.last = mergeNode(guard, this.last, before);
  }
  initialize() {
    if (this.initialized) return;
    this.initialized = true;
    this.interpreter.initGlobals();
    for (const name of ['NewCustomizeParameter', 'Init'])
      if (this.interpreter.hasFunction(name)) this.interpreter.callFunction(name, []);
  }
  /** Default host behaviour: the clip (and incoming clip for transitions), textures, draw. */
  baseRunning([bg, fg, dst], guard) {
    if (!this.definition.shader)
      throw unsupported(`requires-host-api:Effect:${this.definition.name}`);
    this.inputs = [];
    this.setInput(0, fg, guard);
    const root = this.context.root === this;
    // Two-input programs (transitions, blends) read the second clip before their textures.
    const used = [...this.definition.shader.source.matchAll(/\bINPUT(\d+)\s*\(/g)].map((m) =>
      Number(m[1]),
    );
    const twoInputs = Math.max(1, ...used) > 1 + this.definition.textures.length;
    const transition =
      this.definition.transition || (root && this.context.sceneInputs === 2) || twoInputs;
    if (transition) this.setInput(1, bg, guard);
    this.setTextures(transition ? 2 : 1, guard);
    this.draw(dst, guard);
  }
  /** Frame indices chosen by the script's GetSequenceFrameSpecificIndex(), if any. */
  sequenceIndices() {
    if (!this.interpreter?.hasFunction('GetSequenceFrameSpecificIndex')) return undefined;
    this.initialize();
    const result = this.interpreter.callFunction('GetSequenceFrameSpecificIndex', []);
    if (result.kind !== 'array') throw unsupported('unsupported-script:sequence-index-result');
    return result.items.map((item) => (item.kind === 'ir' ? convert(item.ir, 'int') : undefined));
  }

  setInput(index, value, condition) {
    if (index < 0 || index > 7) throw unsupported('unsupported-script:input-index');
    const node = this.context.filterNode(value, this);
    while (this.inputs.length <= index) this.inputs.push(undefined);
    this.inputs[index] = mergeNode(condition, node, this.inputs[index]);
  }
  setTextures(index, condition) {
    const chosen = this.sequenceIndices();
    this.definition.textures.forEach((group, k) => {
      // A sequence handed over with SetVecTex replaces the configured one.
      const source = this.vecTex?.[k] ?? { definition: this.definition, index: k };
      const count = this.context.frameCount(source.definition, source.index);
      const progress = call('clamp', [
        binary('/', uniform('u_global_time'), uniform('u_total_time')),
        float(0),
        float(1),
      ]);
      const frame =
        chosen?.[k] ??
        call('min', [convert(binary('*', progress, float(count)), 'int'), int(count - 1)]);
      const value = { kind: 'texframe', definition: source.definition, index: source.index, frame };
      this.setInput(index + k, value, condition);
    });
    return this.definition.textures.length;
  }
  /** Values of the parameters a program reads; `overrides` win over stored values. */
  shaderValues(overrides = new Map(), text = this.definition.shader.source) {
    const source = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    const used = new Set(
      [...source.matchAll(/PREFIX\(\s*(\w+)\s*\)|\bparam_(\w+)/g)].map((m) => m[1] ?? m[2]),
    );
    const values = new Map();
    const missing = [];
    for (const name of used) {
      if (timeNames.has(name)) continue;
      const value = overrides.get(name) ?? this.values.get(name);
      if (value) values.set(name, value);
      else missing.push(name);
    }
    if (missing.length) throw unsupported(`requires-parameters:${missing.sort().join(',')}`);
    return values;
  }
  /** DoEffect: draws this effect's program with the current inputs and values. */
  draw(dst, condition) {
    if (!this.definition.shader)
      throw unsupported(`requires-host-api:Effect:${this.definition.name}`);
    if (!/FUNCNAME/.test(this.definition.shader.source))
      throw unsupported('unsupported-script:custom-shader-entry');
    if (this.definition.vertex) this.context.vertexShaders.add(this.definition.name);
    const node = this.graph.addStage({
      shader: this.definition.shader,
      values: this.shaderValues(),
      inputs: [...this.inputs],
      size: this.size,
      definition: this.definition.name,
    });
    if (dst?.kind === 'filter' && dst.node.f === 'output')
      this.graph.output = mergeNode(condition, node, this.graph.output);
    this.last = mergeNode(condition, node, this.last);
    return ir(int(0));
  }

  /** A stored parameter that must be a translation-time constant. */
  constantValue(name, fallback) {
    const value = this.values.get(name);
    if (!value) return fallback;
    if (!isConstant(value)) throw unsupported(`unsupported-script:time-dependent-${name}`);
    return Number(value.value);
  }
  ownValues(names) {
    return Object.fromEntries(
      names.filter((name) => this.values.has(name)).map((name) => [name, this.values.get(name)]),
    );
  }
  unsupported(reason) {
    throw unsupported(reason);
  }

  // Interpreter host interface.
  call(name, argExprs, frame) {
    const handler = hostApi[name];
    if (!handler) throw unsupported(`requires-host-api:${name}`);
    return handler.call(this, argExprs, frame) ?? voidValue;
  }
  name(identifier) {
    if (/^CV_\w+$/.test(identifier)) return ir(int(0));
    if (identifier === 'm_IsNeedCpuFrame') return ir(int(0));
    if (/^GuidHumanSegmentation(Low|High)Precision$/.test(identifier))
      return { kind: 'string', v: humanSegmentationGuid };
    if (/^Guid[A-Z]\w*$/.test(identifier)) return { kind: 'string', v: `host:${identifier}` };
    return undefined;
  }
  assignIndex(container, index, value) {
    return this.context.assignHostIndex(container, index, value, this);
  }
  assignGlobal(identifier) {
    return /^m_\w+$/.test(identifier);
  }
  index(container, index) {
    return this.context.indexHostValue(container, index, this);
  }
  member(value, name) {
    return this.context.memberHostValue(value, name, this);
  }
  assignMember(value, name, assigned) {
    return this.context.assignHostMember(value, name, assigned, this);
  }
  condition(frame) {
    return and(this.guard, frame.active);
  }
}

export { construct, isConstant };
