// Symbolic interpreter for host scripts. Control flow that depends only on constants runs
// directly; time-dependent branches run both ways under a path condition, and values merge
// into GLSL selects. Host API calls are delegated to `host.call`.
import { ScriptError } from './lexer.mjs';
import { evaluate } from './ir-eval.mjs';
import {
  binary,
  bool,
  construct,
  convert,
  float,
  int,
  isConstant,
  isValueType,
  swizzle,
  unary,
  select,
  sizeOf,
  baseOf,
  typeFor,
} from './ir.mjs';
import {
  TRUE,
  FALSE,
  and,
  not,
  or,
  ir,
  isFalse,
  merge,
  coerce,
  defaultValue,
  unsupported,
  constantInt,
  voidValue,
} from './values.mjs';

const maxLoopIterations = 4096;
const maxSymbolicIterations = 24;
const maxSteps = 200000;
// Clip times and host settings a time-dependent loop condition is checked against.
const loopSamples = [];
for (const fps of [24, 25, 30, 60])
  for (const total of [0.5, 1, 2, 3, 5, 10, 20, 60])
    for (let step = 0; step <= 40; step++)
      loopSamples.push({
        u_frame_rate: fps,
        u_total_time: total,
        u_global_time: (total * step) / 40,
        originalResolution: [1920, 1080],
      });
/** True when a time-dependent loop condition is false at every sampled host time. */
function neverHolds(condition) {
  try {
    return loopSamples.every((uniforms) => !evaluate(condition, { ...uniforms }));
  } catch {
    return false;
  }
}
const maxCallDepth = 24;
const compound = { '+=': '+', '-=': '-', '*=': '*', '/=': '/', '%=': '%' };

class Frame {
  constructor() {
    this.scopes = [new Map()];
    this.exit = FALSE;
    this.retval = undefined;
    this.loops = [];
  }
  lookup(name) {
    for (let i = this.scopes.length - 1; i >= 0; i--)
      if (this.scopes[i].has(name)) return this.scopes[i];
    return undefined;
  }
}

export class Interpreter {
  constructor(program, host) {
    this.program = program;
    this.host = host;
    this.depth = 0;
    this.globals = new Map();
  }
  hasFunction(name) {
    return this.program.functions.has(name);
  }
  initGlobals() {
    const frame = new Frame();
    frame.scopes = [this.globals];
    for (const statement of this.program.globals) this.statement(statement, frame, TRUE);
  }

  /** Calls a script function with already-evaluated arguments. */
  callFunction(name, args, lvalues = []) {
    const candidates = (this.program.functions.get(name) ?? []).filter(
      (definition) =>
        definition.params.length >= args.length &&
        definition.params.slice(args.length).every((p) => p.init),
    );
    if (!candidates.length) throw unsupported(`unsupported-script:missing-function-${name}`);
    const definition = candidates.find((d) => d.params.length === args.length) ?? candidates[0];
    if (++this.depth > maxCallDepth) throw unsupported('unsupported-script:recursion');
    try {
      const frame = new Frame();
      frame.scopes = [this.globals, new Map()];
      definition.params.forEach((param, i) => {
        const value = i < args.length ? args[i] : this.expr(param.init, frame, TRUE);
        frame.scopes[1].set(param.name, { type: param.type, value: coerce(value, param.type) });
      });
      this.block(definition.body.body, frame, TRUE);
      definition.params.forEach((param, i) => {
        if (param.type.out && lvalues[i]) lvalues[i](frame.scopes[1].get(param.name).value);
      });
      if (definition.ret.name === 'void') return voidValue;
      if (!frame.retval) throw unsupported(`unsupported-script:no-return-${name}`);
      return coerce(frame.retval, definition.ret);
    } finally {
      this.depth--;
    }
  }

  live(frame, active) {
    let condition = and(active, not(frame.exit));
    for (const loop of frame.loops)
      condition = and(condition, not(or(loop.broken, loop.continued)));
    return condition;
  }
  block(statements, frame, active) {
    frame.scopes.push(new Map());
    try {
      for (const statement of statements) {
        const live = this.live(frame, active);
        if (isFalse(live)) break;
        this.statement(statement, frame, live);
      }
    } finally {
      frame.scopes.pop();
    }
  }
  statement(s, frame, active) {
    const budget = this.host.context ?? this;
    budget.steps = (budget.steps ?? 0) + 1;
    if (budget.steps > maxSteps) throw unsupported('unsupported-script:work-limit');
    switch (s.k) {
      case 'block':
        return this.block(s.body, frame, active);
      case 'empty':
        return;
      case 'decl':
        return this.declare(s, frame, active);
      case 'expr':
        this.expr(s.e, frame, active);
        return;
      case 'if':
        return this.branch(s, frame, active);
      case 'for':
        return this.loop(s, frame, active);
      case 'do':
        return this.loop({ ...s, first: true }, frame, active);
      case 'return': {
        const value = s.e ? this.expr(s.e, frame, active) : voidValue;
        frame.retval = merge(active, value, frame.retval);
        frame.exit = or(frame.exit, active);
        return;
      }
      case 'break':
      case 'continue': {
        const loop = frame.loops.at(-1);
        if (!loop) throw unsupported(`unsupported-script:${s.k}-outside-loop`);
        const key = s.k === 'break' ? 'broken' : 'continued';
        loop[key] = or(loop[key], active);
        return;
      }
      default:
        throw new ScriptError(`syntax: statement ${s.k}`);
    }
  }
  declare(s, frame, active) {
    const scope = frame.scopes.at(-1);
    for (const item of s.items) {
      const type = item.array ? { ...s.type, array: true } : s.type;
      let value;
      if (item.init) value = this.initializer(item.init, type, frame, active);
      else if (item.array && item.sizes?.[0]) {
        const length = constantInt(this.expr(item.sizes[0], frame, active), 'array-size');
        value = {
          kind: 'array',
          items: Array.from({ length }, () => defaultValue({ name: s.type.name })),
        };
      } else value = this.host.declare?.(s.type, item.name) ?? defaultValue(type);
      scope.set(item.name, { type, value: coerce(value, type) });
    }
  }
  initializer(init, type, frame, active) {
    if (init.k !== 'list') return this.expr(init, frame, active);
    return {
      kind: 'array',
      items: init.items.map((item) => {
        const value = this.initializer(item, { name: type.name }, frame, active);
        return item.k === 'list' ? value : coerce(value, { name: type.name });
      }),
    };
  }
  branch(s, frame, active) {
    const condition = this.expr(s.c, frame, active);
    if (condition.kind !== 'ir') throw unsupported('unsupported-script:non-numeric-condition');
    const c = convert(condition.ir, 'bool');
    if (isConstant(c)) {
      const chosen = c.value ? s.t : s.f;
      if (chosen) this.statement(chosen, frame, active);
      return;
    }
    this.statement(s.t, frame, and(active, c));
    if (s.f) this.statement(s.f, frame, and(active, not(c)));
  }
  loop(s, frame, active) {
    frame.scopes.push(new Map());
    const loop = { broken: FALSE, continued: FALSE };
    try {
      if (s.init) this.statement(s.init, frame, active);
      frame.loops.push(loop);
      // Counters advance under the loop's entry condition: an early return or break only
      // guards later effects, so constant bounds stay constant.
      let running = active;
      for (let i = 0; ; i++) {
        if (i > maxLoopIterations) throw unsupported('unsupported-script:loop-limit');
        if (isFalse(this.live(frame, running))) break;
        if (!(s.first && i === 0) && s.c) {
          const condition = convert(this.expr(s.c, frame, running).ir, 'bool');
          if (isConstant(condition) && !condition.value) break;
          if (!isConstant(condition)) {
            if (i >= maxSymbolicIterations || neverHolds(condition)) break;
            running = and(running, condition);
          }
        }
        this.statement(s.body, frame, this.live(frame, running));
        loop.continued = FALSE;
        if (s.step) this.expr(s.step, frame, running);
      }
      if (
        !isConstant(running) &&
        s.c &&
        !neverHolds(convert(this.expr(s.c, frame, running).ir, 'bool'))
      )
        throw unsupported('unsupported-script:time-dependent-loop');
    } finally {
      frame.loops.pop();
      frame.scopes.pop();
    }
  }

  variable(name, frame) {
    const scope = frame.lookup(name);
    if (scope) return scope.get(name);
    return undefined;
  }
  /** Evaluates an expression to a value. */
  expr(e, frame, active) {
    switch (e.k) {
      case 'num':
        return ir(e.float ? float(e.v) : int(e.v));
      case 'bool':
        return ir(bool(e.v));
      case 'str':
        return { kind: 'string', v: e.v };
      case 'name': {
        const variable = this.variable(e.v, frame);
        if (variable) return variable.value;
        const hosted = this.host.name?.(e.v);
        if (hosted) return hosted;
        throw unsupported(`unsupported-script:unknown-name-${e.v}`);
      }
      case 'list':
        return { kind: 'array', items: e.items.map((item) => this.expr(item, frame, active)) };
      case 'sequence':
        return e.items.map((item) => this.expr(item, frame, active)).at(-1);
      case 'cond': {
        const c = convert(this.expr(e.c, frame, active).ir, 'bool');
        if (isConstant(c)) return this.expr(c.value ? e.a : e.b, frame, active);
        return merge(
          c,
          this.expr(e.a, frame, and(active, c)),
          this.expr(e.b, frame, and(active, not(c))),
        );
      }
      case 'binary':
        return this.binaryExpression(e, frame, active);
      case 'unary':
        return this.unaryExpression(e, frame, active);
      case 'postfix': {
        const old = this.expr(e.e, frame, active);
        this.assign(e.e, ir(binary(e.op === '++' ? '+' : '-', old.ir, int(1))), frame, active);
        return old;
      }
      case 'assign': {
        let value = this.expr(e.value, frame, active);
        if (e.op !== '=') {
          if (!compound[e.op]) throw unsupported(`unsupported-script:operator-${e.op}`);
          const old = this.expr(e.target, frame, active);
          value = ir(binary(compound[e.op], old.ir, value.ir));
        }
        return this.assign(e.target, value, frame, active);
      }
      case 'index':
        return this.index(this.expr(e.o, frame, active), this.expr(e.i, frame, active));
      case 'member':
        return this.member(this.expr(e.o, frame, active), e.name);
      case 'call':
        return this.call(e, frame, active);
      default:
        throw new ScriptError(`syntax: expression ${e.k}`);
    }
  }
  binaryExpression(e, frame, active) {
    const a = this.expr(e.a, frame, active);
    if ((e.op === '&&' || e.op === '||') && a.kind === 'ir') {
      const left = convert(a.ir, 'bool');
      if (isConstant(left) && left.value === (e.op === '||')) return ir(left);
    }
    const b = this.expr(e.b, frame, active);
    if (e.op === '+' && a.kind === 'string' && b.kind === 'string')
      return { kind: 'string', v: a.v + b.v };
    if (a.kind !== 'ir' || b.kind !== 'ir') {
      if ((e.op === '==' || e.op === '!=') && a.kind === b.kind)
        return ir(bool((a === b) === (e.op === '==')));
      throw unsupported(`unsupported-script:operator-on-${a.kind === 'ir' ? b.kind : a.kind}`);
    }
    return ir(binary(e.op, a.ir, b.ir));
  }
  unaryExpression(e, frame, active) {
    if (e.op === '++' || e.op === '--') {
      const old = this.expr(e.e, frame, active);
      return this.assign(e.e, ir(binary(e.op === '++' ? '+' : '-', old.ir, int(1))), frame, active);
    }
    const value = this.expr(e.e, frame, active);
    if (value.kind !== 'ir') throw unsupported(`unsupported-script:operator-on-${value.kind}`);
    if (e.op === '~') throw unsupported('unsupported-script:bitwise');
    return ir(unary(e.op, value.ir));
  }
  index(container, index) {
    if (container.kind === 'array') {
      const node = index.ir;
      if (isConstant(node)) {
        const item = container.items[Math.trunc(node.value)];
        if (!item) throw unsupported('unsupported-script:array-index-out-of-range');
        return item;
      }
      let result = container.items.at(-1);
      for (let i = container.items.length - 2; i >= 0; i--)
        result = merge(binary('==', node, int(i)), container.items[i], result);
      return result;
    }
    if (container.kind === 'ir' && isValueType(container.ir.type)) {
      if (!isConstant(index.ir)) throw unsupported('unsupported-script:dynamic-component-index');
      if (container.ir.type.startsWith('mat'))
        throw unsupported('unsupported-script:matrix-column');
      return ir(swizzle(container.ir, 'xyzw'[Math.trunc(index.ir.value)]));
    }
    return (
      this.host.index?.(container, index) ?? fail(`unsupported-script:index-${container.kind}`)
    );
  }
  member(value, name) {
    if (value.kind === 'ir') return ir(swizzle(value.ir, name));
    if (value.kind === 'array' && name === 'length')
      return { kind: 'method', call: () => ir(int(value.items.length)) };
    if (value.kind === 'object' && value.fields.has(name)) return value.fields.get(name);
    return this.host.member?.(value, name) ?? fail(`unsupported-script:member-${name}`);
  }
  call(e, frame, active) {
    if (typeof e.callee !== 'string') {
      const target = this.expr(e.callee, frame, active);
      if (target.kind === 'method')
        return target.call(e.args.map((arg) => this.expr(arg, frame, active)));
      throw unsupported('unsupported-script:indirect-call');
    }
    const name = e.callee;
    const args = () => e.args.map((arg) => this.expr(arg, frame, active));
    if (isValueType(name)) return ir(constructValue(name, args()));
    if (name.endsWith('[]')) return { kind: 'array', items: args() };
    if (this.hasFunction(name) && !this.host.overrides?.has(name)) {
      const lvalues = e.args.map((arg) =>
        arg.k === 'name' || arg.k === 'member' || arg.k === 'index'
          ? (value) => this.assign(arg, value, frame, active)
          : undefined,
      );
      return this.callFunction(name, args(), lvalues);
    }
    return this.host.call(name, e.args, { interpreter: this, frame, active, args });
  }

  /** Assigns through a name, component, element or field; merges under `active`. */
  assign(target, value, frame, active) {
    if (target.k === 'name') {
      const scope = frame.lookup(target.v);
      if (!scope) {
        if (this.host.assignGlobal?.(target.v, value)) return value;
        throw unsupported(`unsupported-script:unknown-name-${target.v}`);
      }
      const variable = scope.get(target.v);
      const next = merge(active, coerce(value, variable.type), variable.value);
      scope.set(target.v, { ...variable, value: next });
      return next;
    }
    if (target.k === 'member') {
      const container = this.expr(target.o, frame, active);
      if (container.kind === 'object') {
        const fields = new Map(container.fields).set(target.name, value);
        return this.assign(target.o, { ...container, fields }, frame, active) && value;
      }
      if (container.kind !== 'ir') {
        const updated =
          this.host.assignMember?.(container, target.name, value) ??
          fail(`unsupported-script:member-assign-${target.name}`);
        if (updated !== container) this.assign(target.o, updated, frame, active);
        return value;
      }
      this.assign(
        target.o,
        ir(replaceComponents(container.ir, target.name, value.ir)),
        frame,
        active,
      );
      return value;
    }
    if (target.k === 'index') {
      const container = this.expr(target.o, frame, active);
      const index = this.expr(target.i, frame, active);
      if (container.kind === 'array') {
        const i = constantInt(index, 'array-index');
        const items = [...container.items];
        while (items.length <= i) items.push(voidValue);
        items[i] = value;
        this.assign(target.o, { kind: 'array', items }, frame, active);
        return value;
      }
      if (container.kind === 'ir') {
        const i = constantInt(index, 'component-index');
        this.assign(
          target.o,
          ir(replaceComponents(container.ir, 'xyzw'[i], value.ir)),
          frame,
          active,
        );
        return value;
      }
      return (
        this.host.assignIndex?.(container, index, value) ?? fail('unsupported-script:index-assign')
      );
    }
    throw unsupported('unsupported-script:assignment-target');
  }
}

function fail(reason) {
  throw unsupported(reason);
}

function constructValue(type, args) {
  const values = args.map((arg) => {
    if (arg.kind !== 'ir')
      throw unsupported(`unsupported-script:construct-${type}-from-${arg.kind}`);
    return arg.ir;
  });
  if (!values.length) return defaultValue({ name: type }).ir;
  const base = baseOf(type);
  if (sizeOf(type) === 1) return convert(values[0], type);
  const converted = values.map((value) => convert(value, typeFor(base, sizeOf(value.type))));
  return construct(type, converted);
}

function replaceComponents(vector, components, value) {
  const size = sizeOf(vector.type);
  const lanes = Array.from({ length: size }, (_, i) => swizzle(vector, 'xyzw'[i]));
  const indices = [...components].map((letter) => 'xyzwrgbastpq'.indexOf(letter) % 4);
  indices.forEach((index, i) => {
    lanes[index] =
      indices.length === 1
        ? convert(value, baseOf(vector.type))
        : swizzle(convert(value, typeFor(baseOf(vector.type), indices.length)), 'xyzw'[i]);
  });
  return construct(vector.type, lanes);
}

export { select, unary };
