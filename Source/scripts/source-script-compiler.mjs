// Offline compiler for downloaded effect host scripts. It runs a script once with
// symbolic time, records every DoEffect as a render stage, and folds the
// per-frame arithmetic into GLSL parameter expressions. The application only
// executes the resulting bounded GPU stages; scripts never run at render time.
//
// Modules: parser (syntax), values/builtins (constant folding and GLSL text),
// resources (scripts, kernels, parameters), stages (render graph), merge
// (time-dependent control flow) and host-api (functions scripts may call).
import { decoded } from './source-resources.mjs';
import { CompileError, fail } from './source-script-parser.mjs';
import {
  binary,
  condition,
  constant,
  convert,
  isNumeric,
  known,
  nominal,
  resetHelpers,
  select,
  symbol,
  truth,
  unary,
  vectorSize,
} from './source-script-values.mjs';
import { construct } from './source-script-builtins.mjs';
import {
  HOST_PARAMS,
  TRANS_TC,
  configDefault,
  kernels,
  normalType,
  program,
  scriptText,
  textureGroups,
} from './source-script-resources.mjs';
import {
  BOX_BODY,
  NATIVE_KERNELS,
  SELECT_BODY,
  outputSize,
  stageMethods,
} from './source-script-stages.mjs';
import { mergeMethods } from './source-script-merge.mjs';
import { hostMethods } from './source-script-host-api.mjs';
import { EMPTY, SCENE, Signal, data } from './source-script-state.mjs';

export { CompileError, scriptText };
const MAX_STEPS = 200000;
const MAX_LOOP = 4096;
const MAX_DEPTH = 64;
const SWIZZLE = 'xyzwrgbastpq';

class Compiler {
  constructor({ script, body, config, textures, adjustable }) {
    this.adjustable = adjustable;
    this.textures = textures;
    this.steps = 0;
    this.usedKernels = new Set();
    this.state = { effects: [], stages: [], final: undefined, frames: [] };
    this.parks = { return: [], break: [], continue: [] };
    this.selector = this.instance({ name: 'select', config: {}, body: SELECT_BODY });
    this.boxFilter = this.instance({ name: 'box', config: {}, body: BOX_BODY });
    this.top = this.instance({
      name: config.NAME,
      config,
      body,
      script: program(script),
      top: true,
    });
  }

  compile() {
    const script = this.fx(this.top).def.script;
    const [w, h] = outputSize();
    const pitch = binary('*', w, constant(4, 'int'));
    this.withEffect(this.top, () => {
      if (script.functions.has('Prepare')) this.callUser('Prepare', [w, h, pitch]);
      if (!script.functions.has('Running')) fail('no Running function');
      const output = data({ k: 'dst', fx: this.top });
      this.callUser('Running', [data(SCENE), data(SCENE), output, w, h, pitch]);
    });
    return this.assemble();
  }

  // ---------- effect instances
  instance(def) {
    const fx = {
      id: this.state.effects.length,
      def,
      params: new Map(),
      declared: {},
      inputs: [],
      fbos: [],
      pending: undefined,
      out: undefined,
      geometry: { scale: 1 },
      source: SCENE,
      background: SCENE,
      children: new Map(),
      globals: new Map(),
    };
    this.state.effects.push(fx);
    if (def.script)
      this.withEffect(fx.id, () => {
        for (const global of def.script.globals) this.execute(global, true);
        for (const name of ['Init', 'NewCustomizeParameter'])
          if (def.script.functions.has(name)) this.callUser(name, []);
      });
    return fx.id;
  }
  fx(id = this.current) {
    return this.state.effects[id];
  }
  withEffect(id, run) {
    const previous = this.current;
    this.current = id;
    try {
      return run();
    } finally {
      this.current = previous;
    }
  }
  /** The nested effect instance for GLEffect("GUID"), created on first use. */
  child(guid) {
    const key = guid.toUpperCase();
    const parent = this.fx();
    if (parent.children.has(key)) return parent.children.get(key);
    const kernel = kernels().get(key);
    if (!kernel) fail(`missing-kernel:${key}`);
    if (!kernel.frag && !NATIVE_KERNELS.includes(kernel.name))
      fail(`kernel-without-shader:${kernel.name}`);
    this.usedKernels.add(kernel);
    const id = this.instance({
      name: kernel.name,
      config: kernel.config,
      body: kernel.frag ? TRANS_TC + decoded(kernel.frag) : '',
      kernel,
      script: kernel.script ? program(scriptText(kernel.script)) : undefined,
    });
    this.fx().children.set(key, id);
    return id;
  }

  // ---------- parameters
  parameter(fx, name) {
    if (fx.params.has(name)) return fx.params.get(name).v;
    const declared = (fx.def.config.PARAMS ?? []).find((p) => p.NAME === name);
    if (declared) {
      const value = configDefault(declared);
      if (!value) fail(`parameter-type:${name}`);
      if (fx.def.top && this.adjustable?.includes(name))
        return symbol('float(param_' + name + ')', value.type, { n: declared.DEFAULT });
      return value.v;
    }
    if (HOST_PARAMS[name]) return HOST_PARAMS[name]();
    fail(`unknown-parameter:${name}`);
  }
  setParameter(fx, name, v, type) {
    if (!isNumeric(v)) fail(`parameter ${name}`);
    const declared = (fx.def.config.PARAMS ?? []).find((p) => p.NAME === name);
    const kind = declared ? configDefault(declared)?.type : (fx.declared[name] ?? type ?? v.t);
    fx.params.set(name, { v, type: kind });
  }

  // ---------- variables
  frame() {
    return this.state.frames.at(-1);
  }
  lookup(name) {
    const frame = this.frame();
    for (let i = (frame?.scopes.length ?? 0) - 1; i >= 0; i--)
      if (frame.scopes[i].has(name)) return frame.scopes[i];
    const globals = this.fx().globals;
    if (globals.has(name)) return globals;
  }
  read(name) {
    const scope = this.lookup(name);
    if (scope) return scope.get(name).v;
    if (name === 'M_PI') return constant(Math.PI);
    if (/^CV_/.test(name)) return constant(0, 'int');
    fail(`undefined:${name}`);
  }
  declare(name, type, v, global = false) {
    const scope = global ? this.fx().globals : this.frame().scopes.at(-1);
    scope.set(name, { v: this.coerce(v, type), type });
  }
  coerce(v, type) {
    if (!v || !type) return v;
    const t = normalType(type);
    if (['int', 'float', 'bool'].includes(t) && isNumeric(v)) {
      if (vectorSize(v.t) > 1) fail(`assign ${v.t} to ${t}`);
      return convert(v, t);
    }
    if (/^[iu]?vec[234]$/.test(t) && isNumeric(v)) {
      if (vectorSize(v.t) === 1) return construct(t, [v]);
      if (vectorSize(v.t) !== vectorSize(t)) fail(`assign ${v.t} to ${t}`);
      return known(v) && /^i/.test(t) ? constant(v.c.map(Math.trunc), t) : { ...v, t };
    }
    return v;
  }
  assign(target, v) {
    if (target.x === 'id') {
      const scope = this.lookup(target.v) ?? this.fx().globals;
      const entry = scope.get(target.v);
      scope.set(target.v, { v: this.coerce(v, entry?.type), type: entry?.type });
      return;
    }
    if (target.x !== 'mem' && target.x !== 'idx') fail(`assign to ${target.x}`);
    const base = this.evaluate(target.a);
    if (base?.t === 'data' || base?.t === 'object') return;
    if (base?.t === 'array') {
      const index = this.evaluate(target.i);
      if (!known(index)) fail('time-dependent array index');
      const items = [...base.items];
      items[index.c] = v;
      this.assign(target.a, { ...base, items });
      return;
    }
    if (!isNumeric(base)) fail(`assign into ${base?.t}`);
    this.assign(target.a, this.withComponents(base, target, v));
  }
  // `base` with the components selected by `target` (.xy or [i]) replaced by `v`.
  withComponents(base, target, v) {
    let components;
    if (target.x === 'mem') components = [...target.name].map((c) => SWIZZLE.indexOf(c) % 4);
    else {
      const index = this.evaluate(target.i);
      if (!known(index)) fail('time-dependent component index');
      components = [index.c];
    }
    const parts = Array.from({ length: vectorSize(base.t) }, (_, i) => this.component(base, i));
    components.forEach((component, j) => {
      parts[component] = components.length > 1 ? this.component(v, j) : v;
    });
    return construct(base.t, parts);
  }
  component(v, i) {
    if (!isNumeric(v)) fail('component of non-vector');
    if (vectorSize(v.t) === 1) return v;
    const type = /^i/.test(v.t) ? 'int' : 'float';
    if (known(v)) return constant(v.c[i], type);
    if (v.parts) return this.coerce(v.parts[i], type);
    const n = nominal(v);
    return symbol(`(${v.e}).${'xyzw'[i]}`, type, { n: n?.[i] });
  }
  zero(type) {
    const t = normalType(type);
    if (t === 'int') return constant(0, 'int');
    if (t === 'float') return constant(0, 'float');
    if (t === 'bool') return constant(false, 'bool');
    if (/^[iu]?vec[234]$/.test(t)) return construct(t, []);
    if (t === 'FilterData') return data(EMPTY);
    return { t: 'object', type: t };
  }

  // ---------- statements
  execute(statement, global = false) {
    if (++this.steps > MAX_STEPS) fail('too-long');
    switch (statement.s) {
      case 'block':
        return this.block(statement);
      case 'decl':
        for (const item of statement.items) this.declareItem(statement.type, item, global);
        return;
      case 'expr':
        this.evaluate(statement.e);
        return;
      case 'if': {
        const c = this.evaluate(statement.c);
        const decided = truth(c);
        if (decided === undefined) return this.branch(condition(c), statement.a, statement.b);
        if (decided) return this.execute(statement.a);
        return statement.b ? this.execute(statement.b) : undefined;
      }
      case 'for':
        return this.loop(statement, false);
      case 'do':
        return this.loop(statement, true);
      case 'switch':
        return this.switchStatement(statement);
      case 'return':
        return new Signal('return', statement.e ? this.evaluate(statement.e) : undefined);
      case 'break':
      case 'continue':
        return new Signal(statement.s);
    }
    fail(`statement ${statement.s}`);
  }
  block(statement) {
    this.frame().scopes.push(new Map());
    try {
      for (const inner of statement.body) {
        const signal = this.execute(inner);
        if (signal) return signal;
      }
    } finally {
      this.frame().scopes.pop();
    }
  }
  declareItem(declaredType, item, global) {
    const type = normalType(declaredType);
    if (item.size === undefined) {
      const v = item.init ? this.evaluate(item.init) : this.zero(type);
      if (v?.t === 'array') this.scopeFor(global).set(item.name, { v });
      else this.declare(item.name, type, v, global || !this.state.frames.length);
      return;
    }
    const size = item.size ? this.evaluate(item.size) : undefined;
    if (size && !known(size)) fail('time-dependent array size');
    const v = item.init ? this.evaluate(item.init) : { t: 'array', items: [] };
    if (v?.t !== 'array') fail('array initializer');
    // C zero-fills the elements an initializer leaves out.
    const items = v.items.map((element) => this.coerce(element, type));
    while (size && items.length < size.c) items.push(this.zero(type));
    this.scopeFor(global).set(item.name, { v: { t: 'array', items } });
  }
  scopeFor(global) {
    return global ? this.fx().globals : this.frame().scopes.at(-1);
  }
  switchStatement(statement) {
    const v = this.evaluate(statement.e);
    if (!known(v)) fail('time-dependent switch');
    const depth = this.frame().scopes.length;
    this.parks.break.push([]);
    let signal;
    try {
      signal = this.switchCases(statement, v);
    } catch (error) {
      this.parks.break.pop();
      throw error;
    }
    if (!signal) return this.settle('break', depth);
    if (this.parks.break.pop().length) fail('time-dependent break');
    return signal;
  }
  switchCases(statement, v) {
    let start = statement.cases.findIndex(
      (item) => item.v !== null && this.evaluate(item.v).c === v.c,
    );
    if (start < 0) start = statement.cases.findIndex((item) => item.v === null);
    if (start < 0) return;
    for (const item of statement.cases.slice(start))
      for (const inner of item.body) {
        const signal = this.execute(inner);
        if (signal?.kind === 'break') return;
        if (signal) return signal;
      }
  }
  // Loops need constant trip counts. A time-dependent break or continue is parked
  // and merged when the loop (or iteration) ends.
  loop(statement, testAfter) {
    this.frame().scopes.push(new Map());
    const depth = this.frame().scopes.length;
    this.parks.break.push([]);
    let signal;
    try {
      if (statement.init) this.execute(statement.init);
      for (let n = 0; ; n++) {
        if (n > MAX_LOOP) fail('unbounded loop');
        if (!testAfter && statement.c && !this.test(statement.c)) break;
        const inner = this.iteration(statement.body, depth);
        if (inner?.kind === 'break') break;
        if (inner?.kind === 'return') {
          signal = inner;
          break;
        }
        if (statement.step) this.evaluate(statement.step);
        if (testAfter && !this.test(statement.c)) break;
      }
    } catch (error) {
      this.parks.break.pop();
      this.frame()?.scopes.pop();
      throw error;
    }
    if (!signal) this.settle('break', depth);
    else if (this.parks.break.pop().length) fail('time-dependent break');
    this.frame().scopes.pop();
    return signal;
  }
  iteration(body, depth) {
    this.parks.continue.push([]);
    let signal;
    try {
      signal = this.execute(body);
    } catch (error) {
      this.parks.continue.pop();
      throw error;
    }
    this.settle('continue', depth);
    return signal;
  }
  test(expression) {
    const c = truth(this.evaluate(expression));
    if (c === undefined) fail('time-dependent loop');
    return c;
  }

  // ---------- expressions
  evaluate(e) {
    if (++this.steps > MAX_STEPS) fail('too-long');
    switch (e.x) {
      case 'num':
        return constant(e.v, e.int ? 'int' : 'float');
      case 'bool':
        return constant(e.v, 'bool');
      case 'str':
        return { t: 'string', c: e.v };
      case 'id':
        return this.read(e.v);
      case 'init':
        return { t: 'array', items: e.items.map((item) => this.evaluate(item)) };
      case 'comma':
        this.evaluate(e.a);
        return this.evaluate(e.b);
      case 'bin':
        return this.binaryExpression(e);
      case 'un':
        return unary(e.op, this.evaluate(e.a));
      case 'pre':
      case 'post': {
        const old = this.evaluate(e.a);
        const updated = binary(e.op === '++' ? '+' : '-', old, constant(1, 'int'));
        this.assign(e.a, updated);
        return e.x === 'pre' ? updated : old;
      }
      case 'assign': {
        let v = this.evaluate(e.b);
        if (e.op !== '=') v = binary(e.op.slice(0, -1), this.evaluate(e.a), v);
        this.assign(e.a, v);
        return v;
      }
      case 'cond': {
        const c = this.evaluate(e.c);
        const decided = truth(c);
        if (decided !== undefined) return this.evaluate(decided ? e.a : e.b);
        return select(condition(c), this.evaluate(e.a), this.evaluate(e.b));
      }
      case 'mem':
        return this.member(e);
      case 'idx':
        return this.index(e);
      case 'call':
        return this.call(e);
    }
    fail(`expression ${e.x}`);
  }
  binaryExpression(e) {
    if (e.op !== '&&' && e.op !== '||') return binary(e.op, this.evaluate(e.a), this.evaluate(e.b));
    // Short-circuit when the left side is constant.
    const a = this.evaluate(e.a);
    const decided = known(a) ? truth(a) : undefined;
    if (decided === (e.op === '||')) return constant(decided, 'bool');
    const b = this.evaluate(e.b);
    if (decided === undefined) return binary(e.op, a, b);
    return known(b) ? constant(truth(b), 'bool') : convert(b, 'bool');
  }
  member(e) {
    const base = this.evaluate(e.a);
    if (base?.t === 'data' || base?.t === 'object') return base;
    if (!isNumeric(base)) fail(`member of ${base?.t}`);
    if (!/^[xyzwrgbastpq]{1,4}$/.test(e.name)) fail(`member ${e.name}`);
    const parts = [...e.name].map((c) => this.component(base, SWIZZLE.indexOf(c) % 4));
    if (parts.length === 1) return parts[0];
    return construct(`${/^i/.test(base.t) ? 'ivec' : 'vec'}${parts.length}`, parts);
  }
  index(e) {
    const base = this.evaluate(e.a);
    const index = this.evaluate(e.i);
    if (!known(index)) fail('time-dependent index');
    if (base?.t === 'array') {
      if (index.c < 0 || index.c >= base.items.length) fail('index out of range');
      return base.items[index.c];
    }
    // GetVecTex()[group][frame]
    if (base?.t === 'textures') return { t: 'sequence', g: index.c };
    if (base?.t === 'sequence') return data({ k: 'tex', g: base.g, f: index.c });
    if (isNumeric(base)) return this.component(base, index.c);
    fail(`index into ${base?.t}`);
  }

  callUser(name, args, argExprs = []) {
    const overloads = this.fx().def.script?.functions.get(name) ?? [];
    const fn = overloads.find((f) => f.params.length === args.length);
    if (!fn) fail(`call:${name}/${args.length}`);
    if (this.state.frames.length > MAX_DEPTH) fail('recursion');
    const scope = new Map();
    fn.params.forEach((param, i) => {
      const type = normalType(param.type);
      scope.set(param.name, { v: this.coerce(args[i], type), type });
    });
    this.state.frames.push({ fx: this.current, scopes: [scope] });
    this.parks.return.push([]);
    let result;
    try {
      result = this.functionBody(fn);
    } finally {
      this.parks.return.pop();
      const frame = this.state.frames.pop();
      fn.params.forEach((param, i) => {
        if (param.reference && argExprs[i] && ['id', 'mem', 'idx'].includes(argExprs[i].x))
          this.assign(argExprs[i], frame.scopes[0].get(param.name).v);
      });
    }
    return result && isNumeric(result) ? this.coerce(result, normalType(fn.type)) : result;
  }
  functionBody(fn) {
    const signal = this.execute(fn.body);
    let result = signal?.kind === 'return' ? signal.value : undefined;
    // A function that falls off its end yields the zero value of its type.
    if (result === undefined && fn.type !== 'void') result = this.zero(fn.type);
    for (const parked of this.parks.return.at(-1).reverse()) {
      const { state, mapB } = this.join(parked.cond, parked.before, parked.state, this.state);
      const value = parked.value ?? (fn.type === 'void' ? undefined : this.zero(fn.type));
      result = this.mergeIn(state, parked.cond, value, result, mapB);
      this.state = state;
    }
    return result;
  }
}
Object.assign(Compiler.prototype, stageMethods, mergeMethods, hostMethods);

/** Compiles one effect's host script into render stages, or throws CompileError. */
export function compileScript({ script, body, config, adjustable }) {
  resetHelpers();
  const compiler = new Compiler({
    script,
    body: TRANS_TC + body,
    config,
    textures: textureGroups(config),
    adjustable,
  });
  return compiler.compile();
}
