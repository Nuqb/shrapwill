// Host API used by effect scripts, implemented as translation-time operations. Each
// handler runs with `this` bound to the calling EffectRun. Anything absent here makes the
// item unavailable with reason `requires-host-api:<name>`.
import path from 'node:path';
import { binary, call, float, int, isConstant, uniform } from './ir.mjs';
import { and, constantInt, ir, merge, scalarOf, unsupported } from './values.mjs';
import { matApi } from './host-mats.mjs';

const zero = () => ir(int(0));
const seconds = uniform('u_global_time');
const frames = (name) => ({
  ...binary('*', uniform(name), uniform('u_frame_rate')),
  frames: true,
  seconds: uniform(name),
});

function parameterName(value) {
  if (value.kind === 'string') return value.v;
  throw unsupported('unsupported-script:parameter-name');
}
function prefixName(expression, evaluate) {
  return expression.k === 'name' ? expression.v : parameterName(evaluate(expression));
}
/** Writes a value into the effect's parameter store under the current condition. */
function store(run, name, value, condition) {
  if (value.kind === 'ir') {
    const previous = run.values.get(name);
    run.values.set(name, previous ? merge(condition, value, ir(previous)).ir : value.ir);
  } else run.prefixes.set(name, merge(condition, value, run.prefixes.get(name)));
}
function declare(argExprs, context) {
  const [name, value] = context.args();
  const key = parameterName(name);
  if (!this.values.has(key) && value) store(this, key, value, this.condition(context));
}
function setParameter(argExprs, context) {
  const [name, value] = context.args();
  store(this, parameterName(name), value, this.condition(context));
}
/** SetInputFilterData(index&, data): binds an input; a variable index advances. */
function bindInput(argExprs, context, { advance }) {
  const [indexValue, data] = context.args();
  const index = scalarOf(indexValue, 'input-index');
  // An index that differs between time-dependent branches binds each candidate slot
  // under its own condition.
  for (const slot of candidateValues(index))
    this.setInput(slot, data, and(this.condition(context), binary('==', index, int(slot))));
  if (advance && argExprs[0].k === 'name')
    context.interpreter.assign(
      argExprs[0],
      ir(binary('+', index, int(1))),
      context.frame,
      context.active,
    );
}
/** Integer values a constant or select-of-constants expression can take. */
function candidateValues(node) {
  if (isConstant(node)) return [Math.trunc(Number(node.value))];
  if (node.op === 'sel')
    return [...new Set([...candidateValues(node.a), ...candidateValues(node.b)])];
  if (node.op === 'bin' && ['+', '-'].includes(node.o) && isConstant(node.b)) {
    const offset = Number(node.b.value) * (node.o === '+' ? 1 : -1);
    return candidateValues(node.a).map((value) => value + offset);
  }
  throw unsupported('unsupported-script:time-dependent-input-index');
}

export const hostApi = {
  ...matApi,
  GetCurrentTime: () => ir(frames('u_global_time')),
  GetTotalTime: () => ir(frames('u_total_time')),
  GetFrameRate: () => ir(uniform('u_frame_rate')),
  /** The folder holding the effect's configuration, where its layout files live. */
  GetFolderPath() {
    if (!this.definition.conf || this.definition.conf.startsWith('host:'))
      throw unsupported('requires-host-api:GetFolderPath');
    return { kind: 'string', v: path.dirname(this.definition.conf) };
  },
  LogInfo: zero,
  LogError: zero,
  SetMSAA: zero,
  SetClearBuffer: zero,
  CreateRGBAInput: zero,
  InputTypeMapSetIsBGR: zero,
  Base_Prepare: zero,
  Prepare: zero,
  NewFboTexture: zero,
  NewIntParam: declare,
  NewFloatParam: declare,
  NewBoolParam: declare,
  NewVec2Param: declare,
  NewVec3Param: declare,
  NewVec4Param: declare,
  NewMatrix4x4Param: declare,
  SetIntParam: setParameter,
  SetFloatParam: setParameter,
  SetBoolParam: setParameter,
  SetVec2Param: setParameter,
  SetVec3Param: setParameter,
  SetVec4Param: setParameter,
  SetMatrix4x4Param: setParameter,
  PREFIX(argExprs, context) {
    const name = prefixName(argExprs[0], (e) =>
      context.interpreter.expr(e, context.frame, context.active),
    );
    if (this.values.has(name)) return ir(this.values.get(name));
    if (this.prefixes.has(name)) return this.prefixes.get(name);
    if (name === 'global_time' || name === 'current_pos') return ir(seconds);
    if (name === 'total_time' || name === 'total_len') return ir(uniform('u_total_time'));
    throw unsupported(`requires-parameters:${name}`);
  },
  SET_PREFIX(argExprs, context) {
    const args = context.args();
    if (args.length === 2)
      return store(this, parameterName(args[0]), args[1], this.condition(context));
    const [effect, name, value] = args;
    if (effect.kind !== 'effect') throw unsupported('unsupported-script:SET_PREFIX-target');
    store(effect.run, parameterName(name), value, this.condition(context));
  },
  GLEffect(argExprs, context) {
    const [guid] = context.args();
    return { kind: 'effect', run: this.context.effect(parameterName(guid)) };
  },
  Effect(argExprs, context) {
    const guid = parameterName(context.args()[0]);
    if (guid.startsWith('host:')) throw unsupported(`requires-host-api:${guid.slice(5)}`);
    return { kind: 'effect', run: this.context.effect(guid, { plugin: true }) };
  },
  /** IntPtr(n): an n-element integer array (frame index results). */
  IntPtr(argExprs, context) {
    const length = constantInt(context.args()[0], 'array-size');
    return { kind: 'array', items: Array.from({ length }, () => ir(int(0))) };
  },
  Running(argExprs, context) {
    const args = context.args();
    const [effect, bg, fg, dst, width, height] = args;
    if (effect?.kind !== 'effect') throw unsupported('unsupported-script:Running-target');
    const size = { w: scalarOf(width, 'width'), h: scalarOf(height, 'height') };
    effect.run.run({ bg, fg, dst, size, guard: this.condition(context) });
    return zero();
  },
  Base_Running(argExprs, context) {
    const [bg, fg, dst] = context.args();
    this.baseRunning([bg, fg, dst], this.condition(context));
    return zero();
  },
  DoEffect(argExprs, context) {
    const [dst] = context.args();
    return this.draw(dst, this.condition(context));
  },
  SetInputFilterData(argExprs, context) {
    bindInput.call(this, argExprs, context, { advance: true });
  },
  SetInputRGBDataStatic(argExprs, context) {
    bindInput.call(this, argExprs, context, { advance: false });
  },
  SetInputRGBData(argExprs, context) {
    bindInput.call(this, argExprs, context, { advance: false });
  },
  SetInputTextures(argExprs, context) {
    const [indexValue] = context.args();
    const index = constantInt(indexValue, 'input-index');
    const count = this.setTextures(index, this.condition(context));
    if (argExprs[0].k === 'name')
      context.interpreter.assign(
        argExprs[0],
        ir(int(index + count)),
        context.frame,
        context.active,
      );
  },
  SwapFboTexture(argExprs, context) {
    const slot = constantInt(context.args()[0], 'fbo-slot');
    if (!this.last) throw unsupported('unsupported-script:swap-before-draw');
    this.fbos.set(
      slot,
      merge(this.condition(context), { kind: 'filter', node: this.last }, this.fbos.get(slot)),
    );
  },
  GetFboTextureNum(argExprs, context) {
    const slot = constantInt(context.args()[0], 'fbo-slot');
    const value = this.fbos.get(slot);
    if (!value) throw unsupported('unsupported-script:empty-fbo');
    return { kind: 'fboref', node: value.node };
  },
  GetDstFboTextureNum(argExprs, context) {
    const [effect] = context.args();
    // Without an effect it names this effect's own last draw.
    if (!effect && this.last) return { kind: 'fboref', node: this.last };
    if (effect?.kind !== 'effect' || !effect.run.last)
      throw unsupported('unsupported-script:empty-effect-output');
    return { kind: 'fboref', node: effect.run.last };
  },
  FilterData(argExprs, context) {
    const [source] = context.args();
    if (!source) return { kind: 'filter', node: { f: 'empty' } };
    return { kind: 'filter', node: this.context.filterNode(source, this) };
  },
  GetVecTex() {
    return { kind: 'texset', definition: this.definition, overrides: this.vecTex };
  },
  /** SetVecTex(effect, slot, vecTex[i]): hands a texture sequence to a sub-effect. */
  SetVecTex(argExprs, context) {
    const [effect, slot, group] = context.args();
    if (effect?.kind !== 'effect' || group?.kind !== 'texgroup')
      throw unsupported('requires-host-api:SetVecTex');
    effect.run.vecTex = { ...effect.run.vecTex, [constantInt(slot, 'texture-slot')]: group };
  },
  GetSize(argExprs, context) {
    const [value] = context.args();
    if (value.kind === 'texgroup')
      return ir(int(this.context.frameCount(value.definition, value.index)));
    if (value.kind === 'texset') return ir(int(value.definition.textures.length));
    if (value.kind === 'array') return ir(int(value.items.length));
    throw unsupported('unsupported-script:GetSize');
  },
  KeySpline(argExprs, context) {
    const [points, x] = context.args();
    return ir(call('KeySpline', [scalarOf(points), scalarOf(x)]));
  },
};

// GLSL built-ins callable from host scripts.
for (const name of [
  'abs',
  'sign',
  'floor',
  'ceil',
  'fract',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'exp',
  'log',
  'exp2',
  'log2',
  'sqrt',
  'inversesqrt',
  'radians',
  'degrees',
  'mod',
  'min',
  'max',
  'clamp',
  'mix',
  'step',
  'smoothstep',
  'pow',
  'round',
  'trunc',
  'length',
  'distance',
  'dot',
  'normalize',
  'cross',
])
  hostApi[name] = function builtin(argExprs, context) {
    return ir(
      call(
        name,
        context.args().map((value) => scalarOf(value, name)),
      ),
    );
  };

export { float, isConstant };
