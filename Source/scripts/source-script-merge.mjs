// Time-dependent control flow for the offline script compiler. Both sides of a
// branch whose condition changes per frame are executed. Values merge into GLSL
// ?: expressions; when the sides render different stages, both are kept and a
// selector stage picks the active image per frame. An early return, break or
// continue on one side is parked and merged when its function, loop or loop
// iteration finishes.
import { fail } from './source-script-parser.mjs';
import { select, symbol } from './source-script-values.mjs';
import { Signal, cloneState, data, same } from './source-script-state.mjs';

const MAX_RECORDED_STAGES = 96;

export const mergeMethods = {
  branch(cond, a, b) {
    const before = cloneState(this.state);
    const signalA = this.execute(a);
    const stateA = this.state;
    this.state = cloneState(before);
    const signalB = b ? this.execute(b) : undefined;
    const stateB = this.state;
    const [kindA, kindB] = [signalA?.kind, signalB?.kind];
    if (kindA && kindB && kindA !== kindB) fail('time-dependent control flow');
    if (!kindA !== !kindB) {
      const kind = kindA ?? kindB;
      const parked = this.parks[kind].at(-1);
      if (!parked) fail(`time-dependent ${kind}`);
      parked.push(
        kindA
          ? { cond, before, state: stateA, value: signalA.value }
          : { cond: `!${cond}`, before, state: stateB, value: signalB.value },
      );
      this.state = kindA ? stateB : stateA;
      return;
    }
    const { state, mapB } = this.join(cond, before, stateA, stateB);
    this.state = state;
    if (kindA === 'return')
      return new Signal('return', this.mergeIn(state, cond, signalA.value, signalB.value, mapB));
    if (kindA) return new Signal(kindA);
  },

  /** Merges states parked by `kind` into the current state; `depth` trims block scopes. */
  settle(kind, depth) {
    for (const parked of this.parks[kind].pop().reverse()) {
      const frame = parked.state.frames.at(-1);
      frame.scopes.length = Math.min(frame.scopes.length, depth);
      this.state = this.join(parked.cond, parked.before, parked.state, this.state).state;
    }
  },

  mergeIn(state, cond, a, b, mapB = (ref) => ref) {
    if (a === undefined && b === undefined) return a;
    if (a?.t === 'data' && b?.t === 'data')
      return data(this.choose(state, cond, a.ref, mapB(b.ref)));
    if (a?.t === 'mat' && b?.t === 'mat') {
      if (!same(a.geometry, b.geometry)) fail('time-dependent image size');
      return { ...a, ref: this.choose(state, cond, a.ref, mapB(b.ref)) };
    }
    if (same(a, b)) return a;
    return select(cond, a, b);
  },

  /** An image that is `a` while `cond` holds and `b` otherwise. */
  choose(state, cond, a, b) {
    if (same(a, b)) return a;
    if (!a || !b) fail('time-dependent output');
    const geometry = a.k === 'stage' ? state.stages[a.i].geometry : { scale: 1 };
    if (state.stages.length >= MAX_RECORDED_STAGES) fail('too-many-stages');
    state.stages.push({
      fx: this.selector,
      inputs: [a, b],
      geometry,
      defines: { choose: { v: symbol(cond, 'bool'), type: 'bool' } },
    });
    return { k: 'stage', i: state.stages.length - 1 };
  },

  /** Joins the states after the two sides of a branch that started from `before`. */
  join(cond, before, a, b) {
    const state = cloneState(a);
    const mapB = this.joinStages(state, cond, before.stages.length, a, b);
    if (a.final || b.final) state.final = this.choose(state, cond, a.final, mapB(b.final));
    this.joinEffects(state, cond, before, b, mapB);
    state.frames.forEach((frame, f) =>
      frame.scopes.forEach((scope, s) => {
        for (const [key, entry] of scope) {
          const other = b.frames[f]?.scopes[s]?.get(key);
          if (other && !same(entry, other))
            scope.set(key, { ...entry, v: this.mergeIn(state, cond, entry.v, other.v, mapB) });
        }
      }),
    );
    return { state, mapB };
  },

  // Matching stage lists merge parameters; otherwise B's stages are appended.
  joinStages(state, cond, start, a, b) {
    const [newA, newB] = [a.stages.slice(start), b.stages.slice(start)];
    const shape = (s) => [s.fx, s.inputs, s.geometry, s.format, Object.keys(s.defines).sort()];
    if (newA.length === newB.length && newA.every((s, i) => same(shape(s), shape(newB[i])))) {
      newA.forEach((sa, i) => {
        const sb = newB[i];
        const defines = {};
        for (const key of Object.keys(sa.defines)) {
          const [da, db] = [sa.defines[key], sb.defines[key]];
          defines[key] = same(da, db)
            ? da
            : { v: select(cond, da.v, db.v), type: da.type ?? db.type };
        }
        state.stages[start + i] = { ...sa, defines };
      });
      return (ref) => ref;
    }
    const offset = newA.length;
    const mapB = (ref) =>
      ref?.k === 'stage' && ref.i >= start ? { ...ref, i: ref.i + offset } : ref;
    for (const stage of newB) state.stages.push({ ...stage, inputs: stage.inputs.map(mapB) });
    return mapB;
  },

  joinEffects(state, cond, before, b, mapB) {
    for (const [i, other] of b.effects.entries()) {
      const fx = state.effects[i];
      if (!fx) {
        // Created only on the second side.
        const [copy] = cloneState({ effects: [other], stages: [], frames: [] }).effects;
        state.effects[i] = {
          ...copy,
          inputs: other.inputs.map(mapB),
          fbos: other.fbos.map(mapB),
          pending: mapB(other.pending),
          out: mapB(other.out),
        };
        continue;
      }
      if (fx.def !== other.def) fail('time-dependent effect creation');
      if (!same(fx.geometry, other.geometry)) fail('time-dependent geometry');
      // A slot left unset on one side was never read there, so the other side's image stands.
      const pick = (x, y) => (x && y ? this.choose(state, cond, x, mapB(y)) : (x ?? mapB(y)));
      for (const key of ['pending', 'out', 'source', 'background'])
        fx[key] = pick(fx[key], other[key]);
      for (const key of ['inputs', 'fbos'])
        fx[key] = Array.from({ length: Math.max(fx[key].length, other[key].length) }, (_, j) =>
          pick(fx[key][j], other[key][j]),
        );
      for (const [guid, id] of other.children) {
        if (fx.children.has(guid) && fx.children.get(guid) !== id)
          fail('time-dependent effect creation');
        fx.children.set(guid, id);
      }
      this.joinParameters(fx, other, cond, before.effects[i]);
      for (const [key, entry] of fx.globals) {
        const otherEntry = other.globals.get(key);
        if (otherEntry && !same(entry, otherEntry))
          fx.globals.set(key, {
            ...entry,
            v: this.mergeIn(state, cond, entry.v, otherEntry.v, mapB),
          });
      }
    }
  },

  // A parameter set on one side only keeps its earlier value on the other.
  joinParameters(fx, other, cond, earlier) {
    for (const key of new Set([...fx.params.keys(), ...other.params.keys()])) {
      const [pa, pb] = [fx.params.get(key), other.params.get(key)];
      const fallback = earlier?.params.get(key) ?? {
        v: this.withEffect(fx.id, () => this.parameter(fx, key)),
        type: (pa ?? pb).type,
      };
      const [va, vb] = [pa ?? fallback, pb ?? fallback];
      fx.params.set(
        key,
        same(va, vb) ? va : { v: select(cond, va.v, vb.v), type: va.type ?? vb.type },
      );
    }
  },
};
