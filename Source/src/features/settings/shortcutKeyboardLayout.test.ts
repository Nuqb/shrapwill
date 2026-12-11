import { describe, expect, it } from 'vitest';
import { actionIds, commands, defaultBindings } from '../../shortcuts';
import {
  bindingFor,
  bindingKey,
  bindingsOnKey,
  canBind,
  commandForBinding,
  keyboardKeys,
  keyboardRows,
  keyboardWidth,
} from './shortcutKeyboardLayout';

describe('shortcut keyboard layout', () => {
  it('fits every key inside the keyboard without overlaps', () => {
    const cells = new Set<string>();
    for (const key of keyboardKeys) {
      expect(key.x + key.w).toBeLessThanOrEqual(keyboardWidth);
      expect(key.y + key.h).toBeLessThanOrEqual(keyboardRows);
      for (let q = key.x * 4; q < (key.x + key.w) * 4; q++)
        for (let row = key.y; row < key.y + key.h; row++) {
          const cell = `${q}:${row}`;
          expect(cells.has(cell), `${key.label} overlaps at ${cell}`).toBe(false);
          cells.add(cell);
        }
    }
  });

  it('shows a key for every default shortcut', () => {
    const tokens = new Set(keyboardKeys.map((k) => k.token).filter(Boolean));
    for (const id of actionIds)
      for (const binding of commands[id].defaults) expect(tokens).toContain(bindingKey(binding));
  });

  it('builds bindings in stored modifier order and finds their commands', () => {
    const bindings = defaultBindings();
    const binding = bindingFor(new Set(['Shift', 'Ctrl'] as const), 'S');
    expect(binding).toBe('Ctrl+Shift+S');
    expect(commandForBinding(bindings, binding)).toBe('save_as');
    expect(bindingsOnKey(bindings, 'S').map((b) => b.id)).toEqual(['save', 'save_as', 'snapping']);
  });

  it('only offers combinations the shortcut rules accept', () => {
    expect(canBind(new Set(), 'Enter')).toBe(false);
    expect(canBind(new Set(['Ctrl'] as const), 'Enter')).toBe(true);
    expect(canBind(new Set(['Alt'] as const), 'F4')).toBe(false);
    expect(canBind(new Set(), 'Numpad7')).toBe(true);
  });
});
