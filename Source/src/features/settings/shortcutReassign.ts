import { conflicts, commands, displayBinding, type ActionId, type Bindings } from '../../shortcuts';

export type MovedBinding = { binding: string; from: ActionId };

/** Bindings in `values` that other commands currently use, and which command loses each. */
export function movedBindings(draft: Bindings, id: ActionId, values: string[]): MovedBinding[] {
  return conflicts(draft, id, values).flatMap((from) =>
    draft[from].filter((binding) => values.includes(binding)).map((binding) => ({ binding, from })),
  );
}

/**
 * The warning shown on `row` after shortcuts moved to `target`: the receiving
 * row names where each key came from; each losing row names its new owner.
 */
export function reassignWarning(
  target: ActionId,
  moved: MovedBinding[],
  row: ActionId,
): string | null {
  if (row === target) {
    const sources = moved.map((m) => `${displayBinding(m.binding)} from ${commands[m.from].name}`);
    return `Moved ${sources.join('; ')}.`;
  }
  const lost = moved.filter((m) => m.from === row);
  if (!lost.length) return null;
  const keys = lost.map((m) => displayBinding(m.binding)).join(', ');
  return `${keys} now runs ${commands[target].name}.`;
}
