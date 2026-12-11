import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { movedBindings, type MovedBinding } from './shortcutReassign';
import {
  assignBindings,
  bindingProblem,
  fromKeyboard,
  type ActionId,
  type Bindings,
} from '../../shortcuts';

/** Which shortcut slot is listening for a key. `index` equal to the count adds a new one. */
export type RecordingSlot = { id: ActionId; index: number };

/** Shortcuts that were moved off other commands by the last assignment, with a way back. */
export type ReassignNotice = {
  id: ActionId;
  moved: MovedBinding[];
  previous: Bindings;
};

type DraftState = [Bindings, Dispatch<SetStateAction<Bindings>>];

type ModifierState = Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey'>;

export function heldModifiers(event: ModifierState) {
  const held = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift'];
  return held.filter(Boolean).join('+');
}

/** What a key press means while a shortcut slot is listening. */
export type RecordedKey =
  | { kind: 'cancel' }
  | { kind: 'ignore' }
  | { kind: 'held'; modifiers: string }
  | { kind: 'problem'; message: string }
  | { kind: 'shortcut'; binding: string };

export function readRecordedKey(event: KeyboardEvent): RecordedKey {
  if (event.key === 'Escape') return { kind: 'cancel' };
  if (event.repeat) return { kind: 'ignore' };
  if (event.getModifierState('AltGraph'))
    return { kind: 'problem', message: 'AltGr types characters. Use the left Ctrl and Alt keys.' };
  const binding = fromKeyboard(event);
  if (!binding) return { kind: 'held', modifiers: heldModifiers(event) };
  const invalid = bindingProblem(binding);
  return invalid ? { kind: 'problem', message: invalid } : { kind: 'shortcut', binding };
}

/** While `active`, captures every key press before the editor's own shortcuts see it. */
function useRecordingKeys(
  active: boolean,
  onKey: (key: RecordedKey) => void,
  onModifiers: (modifiers: string) => void,
) {
  useEffect(() => {
    if (!active) return;
    const listen = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      onKey(readRecordedKey(event));
    };
    const release = (event: KeyboardEvent) => {
      if (['Control', 'Alt', 'Shift'].includes(event.key)) onModifiers(heldModifiers(event));
    };
    window.addEventListener('keydown', listen, true);
    window.addEventListener('keyup', release, true);
    return () => {
      window.removeEventListener('keydown', listen, true);
      window.removeEventListener('keyup', release, true);
    };
  }, [active, onKey, onModifiers]);
}

/**
 * Inline shortcut recording: listens for the next key combination, assigns it
 * straight away, and moves it off any command that already used it.
 */
export function useShortcutRecorder([draft, setDraft]: DraftState) {
  const [recording, setRecording] = useState<RecordingSlot | null>(null),
    [held, setHeld] = useState(''),
    [problem, setProblem] = useState(''),
    [notice, setNotice] = useState<ReassignNotice | null>(null);

  function start(slot: RecordingSlot) {
    setRecording(slot);
    setHeld('');
    setProblem('');
    setNotice(null);
  }
  function cancel() {
    setRecording(null);
    setHeld('');
    setProblem('');
  }
  function assign(id: ActionId, values: string[]) {
    const moved = movedBindings(draft, id, values);
    setNotice(moved.length ? { id, moved, previous: draft } : null);
    setDraft(assignBindings(draft, id, values, true));
    cancel();
  }
  function undoNotice() {
    if (notice) setDraft(notice.previous);
    setNotice(null);
  }

  function handleKey(key: RecordedKey) {
    if (!recording || key.kind === 'ignore') return;
    if (key.kind === 'cancel') return cancel();
    if (key.kind === 'held') return setHeld(key.modifiers);
    if (key.kind === 'problem') {
      setHeld('');
      return setProblem(key.message);
    }
    const values = [...draft[recording.id]];
    values[recording.index] = key.binding;
    assign(recording.id, values);
  }
  useRecordingKeys(!!recording, handleKey, setHeld);

  return {
    recording,
    held,
    problem,
    notice,
    start,
    cancel,
    assign,
    undoNotice,
    dismissNotice: () => setNotice(null),
  };
}

export type ShortcutRecorder = ReturnType<typeof useShortcutRecorder>;
