import { describe, expect, it } from 'vitest';
import { assignBindings, defaultBindings } from '../../shortcuts';
import { movedBindings, reassignWarning } from './shortcutReassign';

describe('shortcut reassignment notices', () => {
  it('finds the command that loses a shortcut', () => {
    const draft = defaultBindings();
    expect(movedBindings(draft, 'split', ['Ctrl+B', 'Ctrl+S'])).toEqual([
      { binding: 'Ctrl+S', from: 'save' },
    ]);
    expect(movedBindings(draft, 'split', ['Ctrl+B'])).toEqual([]);
  });

  it('describes the move on both the receiving and the losing row', () => {
    const moved = [{ binding: 'Ctrl+S', from: 'save' as const }];
    expect(reassignWarning('split', moved, 'split')).toBe('Moved Ctrl+S from Save project.');
    expect(reassignWarning('split', moved, 'save')).toBe(
      'Ctrl+S now runs Split clips at playhead.',
    );
    expect(reassignWarning('split', moved, 'undo')).toBeNull();
  });

  it('assigns a taken shortcut immediately by moving it', () => {
    const next = assignBindings(defaultBindings(), 'split', ['Ctrl+B', 'Ctrl+S'], true);
    expect(next.split).toEqual(['Ctrl+B', 'Ctrl+S']);
    expect(next.save).toEqual([]);
  });
});
