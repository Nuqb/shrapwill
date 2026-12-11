import { actionIds, bindingProblem, type ActionId, type Bindings } from '../../shortcuts';

/** Modifier names in the order shortcut bindings store them. */
export const modifierOrder = ['Ctrl', 'Alt', 'Shift'] as const;
export type Modifier = (typeof modifierOrder)[number];
export type ModifierSet = ReadonlySet<Modifier>;

/**
 * One physical key. `token` is the binding key name used by `shortcuts.ts`;
 * `modifier` marks Ctrl/Alt/Shift keys; keys with neither are inert.
 * Positions and sizes are in key units (1 = a letter key).
 */
export type KeyboardKey = {
  id: string;
  label: string;
  token?: string;
  modifier?: Modifier;
  x: number;
  y: number;
  w: number;
  h: number;
};

type KeySpec =
  | string
  | { label: string; token?: string; modifier?: Modifier; w?: number; h?: number };
type RowSpec = { y: number; x: number; keys: (KeySpec | { gap: number })[] };

const key = (label: string, token: string | undefined = label, w = 1, h = 1): KeySpec => ({
  label,
  token,
  w,
  h,
});
const inert = (label: string, w = 1, h = 1): KeySpec => ({ label, w, h });
const mod = (label: Modifier, w: number): KeySpec => ({ label, modifier: label, w });
const keys = (labels: string) => [...labels].map((label) => key(label));
const functionKeys = (from: number) => [0, 1, 2, 3].map((n) => key(`F${from + n}`));

/** Total keyboard width in key units: main block 15, nav cluster 3, numpad 4, plus gaps. */
export const keyboardWidth = 23;
export const keyboardRows = 6;

const rows: RowSpec[] = [
  {
    y: 0,
    x: 0,
    keys: [
      key('Esc', 'Escape'),
      { gap: 1 },
      ...functionKeys(1),
      { gap: 0.5 },
      ...functionKeys(5),
      { gap: 0.5 },
      ...functionKeys(9),
      { gap: 0.5 },
      inert('PrtSc'),
      inert('ScrLk'),
      inert('Pause'),
    ],
  },
  {
    y: 1,
    x: 0,
    keys: [
      ...keys('`1234567890-='),
      key('Backspace', 'Backspace', 2),
      { gap: 0.5 },
      inert('Ins'),
      key('Home'),
      key('PgUp', 'PageUp'),
      { gap: 0.5 },
      inert('Num'),
      key('/', 'NumpadDivide'),
      key('*', 'NumpadMultiply'),
      key('−', 'NumpadSubtract'),
    ],
  },
  {
    y: 2,
    x: 0,
    keys: [
      key('Tab', 'Tab', 1.5),
      ...keys('QWERTYUIOP[]'),
      key('\\', '\\', 1.5),
      { gap: 0.5 },
      key('Del', 'Delete'),
      key('End'),
      key('PgDn', 'PageDown'),
      { gap: 0.5 },
      key('7', 'Numpad7'),
      key('8', 'Numpad8'),
      key('9', 'Numpad9'),
      key('+', 'NumpadAdd', 1, 2),
    ],
  },
  {
    y: 3,
    x: 0,
    keys: [
      inert('Caps', 1.75),
      ...keys("ASDFGHJKL;'"),
      key('Enter', 'Enter', 2.25),
      { gap: 4 },
      key('4', 'Numpad4'),
      key('5', 'Numpad5'),
      key('6', 'Numpad6'),
    ],
  },
  {
    y: 4,
    x: 0,
    keys: [
      mod('Shift', 2.25),
      ...keys('ZXCVBNM,./'),
      mod('Shift', 2.75),
      { gap: 1.5 },
      key('↑', 'ArrowUp'),
      { gap: 1.5 },
      key('1', 'Numpad1'),
      key('2', 'Numpad2'),
      key('3', 'Numpad3'),
      inert('Enter', 1, 2),
    ],
  },
  {
    y: 5,
    x: 0,
    keys: [
      mod('Ctrl', 1.25),
      inert('Win', 1.25),
      mod('Alt', 1.25),
      key('Space', 'Space', 6.25),
      mod('Alt', 1.25),
      inert('Win', 1.25),
      inert('Menu', 1.25),
      mod('Ctrl', 1.25),
      { gap: 0.5 },
      key('←', 'ArrowLeft'),
      key('↓', 'ArrowDown'),
      key('→', 'ArrowRight'),
      { gap: 0.5 },
      key('0', 'Numpad0', 2),
      key('.', 'NumpadDecimal'),
    ],
  },
];

function layoutRow(row: RowSpec): KeyboardKey[] {
  let x = row.x;
  const placed: KeyboardKey[] = [];
  for (const item of row.keys) {
    if (typeof item === 'object' && 'gap' in item) {
      x += item.gap;
      continue;
    }
    const spec = typeof item === 'string' ? { label: item, token: item } : item;
    const w = spec.w ?? 1;
    placed.push({
      id: `${row.y}:${x}`,
      label: spec.label,
      token: spec.token,
      modifier: spec.modifier,
      x,
      y: row.y,
      w,
      h: spec.h ?? 1,
    });
    x += w;
  }
  return placed;
}

export const keyboardKeys: KeyboardKey[] = rows.flatMap(layoutRow);

/** The key token of a stored binding, e.g. `Ctrl+Shift+S` -> `S`. */
export function bindingKey(binding: string) {
  return binding.split('+').at(-1) ?? '';
}

/** Build the binding string for a key under a set of modifiers. */
export function bindingFor(modifiers: ModifierSet, token: string) {
  return [...modifierOrder.filter((m) => modifiers.has(m)), token].join('+');
}

/** Whether this key can hold a shortcut with the given modifiers. */
export function canBind(modifiers: ModifierSet, token: string) {
  return !bindingProblem(bindingFor(modifiers, token));
}

/** The command assigned to an exact binding, if any. */
export function commandForBinding(bindings: Bindings, binding: string): ActionId | undefined {
  return actionIds.find((id) => bindings[id].includes(binding));
}

/** Every binding that uses a key, with its command, across all modifier combinations. */
export function bindingsOnKey(bindings: Bindings, token: string) {
  return actionIds.flatMap((id) =>
    bindings[id].filter((b) => bindingKey(b) === token).map((binding) => ({ id, binding })),
  );
}
