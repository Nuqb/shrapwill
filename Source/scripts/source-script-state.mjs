// Interpreter state shared by the offline script compiler's modules.
//
// state = {
//   effects: effect instances (the script's own effect, helpers and nested kernels),
//   stages:  recorded render stages, in emission order,
//   final:   the stage written to the script's output,
//   frames:  call frames, each a stack of variable scopes,
// }
// Image references: { k: 'scene' | 'empty' | 'stage' (i) | 'tex' (g, f) | 'dst' (fx) }.
export const SCENE = { k: 'scene' };
export const EMPTY = { k: 'empty' };
export const data = (ref) => ({ t: 'data', ref });
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Control flow leaving a statement: return, break or continue. */
export class Signal {
  constructor(kind, value) {
    this.kind = kind;
    this.value = value;
  }
}

export function cloneState(state) {
  return {
    effects: state.effects.map((fx) => ({
      ...fx,
      params: new Map(fx.params),
      inputs: [...fx.inputs],
      fbos: [...fx.fbos],
      children: new Map(fx.children),
      globals: new Map(fx.globals),
    })),
    stages: [...state.stages],
    final: state.final,
    frames: state.frames.map((frame) => ({
      ...frame,
      scopes: frame.scopes.map((s) => new Map(s)),
    })),
  };
}
