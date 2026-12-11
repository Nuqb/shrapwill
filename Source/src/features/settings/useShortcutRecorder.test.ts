import { describe, expect, it } from 'vitest';
import { readRecordedKey } from './useShortcutRecorder';

const press = (code: string, key: string, options: Partial<KeyboardEvent> = {}) =>
  ({
    code,
    key,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    getModifierState: () => false,
    ...options,
  }) as KeyboardEvent;

describe('inline shortcut recording', () => {
  it('turns a key press into a shortcut, a held modifier, a problem or a cancel', () => {
    expect(readRecordedKey(press('KeyS', 's', { ctrlKey: true }))).toEqual({
      kind: 'shortcut',
      binding: 'Ctrl+S',
    });
    expect(
      readRecordedKey(press('ControlLeft', 'Control', { ctrlKey: true, shiftKey: true })),
    ).toEqual({ kind: 'held', modifiers: 'Ctrl+Shift' });
    expect(readRecordedKey(press('Enter', 'Enter')).kind).toBe('problem');
    expect(readRecordedKey(press('Escape', 'Escape'))).toEqual({ kind: 'cancel' });
    expect(readRecordedKey(press('KeyS', 's', { repeat: true }))).toEqual({ kind: 'ignore' });
  });
});
