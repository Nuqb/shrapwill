import { describe, expect, it } from 'vitest';
import type { DraftChanges, DraftReview } from '../../../services/desktop/agentDraft';
import type { EditorState } from '../../../app/state/useEditorState';
import type { Snapshot } from '../../../types';
import { draftNote } from '../loop/systemPrompt';
import { clipMarkClass, describeValue, fieldChange, marksOf } from './AgentMarks';
import { reviewedState } from './reviewedState';

const changes: DraftChanges = {
  clips: [
    {
      id: 'a',
      name: 'Intro',
      trackId: 'v1',
      kind: 'changed',
      fields: [{ path: 'props.opacity', previous: 0.8 }],
    },
    { id: 'b', name: 'New', trackId: 'v1', kind: 'added', fields: [] },
    { id: 'c', name: 'Gone', trackId: 'v2', kind: 'removed', fields: [], start: 30, duration: 60 },
  ],
  tracks: [{ id: 'v1', name: 'Video 1', kind: 'changed', fields: [] }],
  mediaAdded: [],
  settings: [],
};

describe('review marks', () => {
  const marks = marksOf(changes);

  it('marks added and changed clips, and keeps removed ones by track for outlines', () => {
    expect(clipMarkClass(marks, 'a')).toBe('agent-changed');
    expect(clipMarkClass(marks, 'b')).toBe('agent-added');
    expect(clipMarkClass(marks, 'untouched')).toBe('');
    expect(marks.clips.has('c')).toBe(false);
    expect(marks.removed.get('v2')?.map((c) => c.id)).toEqual(['c']);
    expect(marks.tracks.has('v1')).toBe(true);
  });

  it('finds a changed field and describes the old value', () => {
    const field = fieldChange(marks.clips.get('a'), 'props.opacity');
    expect(field?.previous).toBe(0.8);
    expect(fieldChange(marks.clips.get('a'), 'props.scale')).toBeUndefined();
    expect(describeValue(0.8)).toBe('0.8');
    expect(describeValue(true)).toBe('on');
    expect(describeValue(null)).toBe('not set');
  });
});

describe('review mode', () => {
  const own = { project: { name: 'mine' }, dirty: true, canUndo: true, canRedo: true } as Snapshot;
  const state = { snap: own } as EditorState;

  it('shows the proposal without the user losing their undo or saved state', () => {
    const proposal = { snapshot: { project: { name: 'proposal' }, dirty: false } } as DraftReview;
    const shown = reviewedState(state, proposal).snap;
    expect(shown.project.name).toBe('proposal');
    expect(shown.dirty).toBe(true);
    expect(shown.canUndo).toBe(false);
    expect(reviewedState(state, null)).toBe(state);
  });
});

describe('the note Henry gets about his draft', () => {
  it('says what the user did and what was dropped', () => {
    const skip = {
      kind: 'clip' as const,
      id: 'x',
      name: 'Intro',
      reason: 'You changed this clip too.',
    };
    const accepted = draftNote({ kind: 'accepted', applied: 3, skipped: [skip] }, false, []);
    expect(accepted).toMatch(/accepted your last 3 changes/);
    expect(accepted).toMatch(/Intro \(You changed this clip too\.\)/);
    expect(draftNote({ kind: 'discarded' }, false, [])).toMatch(/discarded/);
    expect(draftNote(undefined, true, [skip])).toMatch(/still waiting.*dropped: Intro/);
    expect(draftNote(undefined, false, [])).toBe('');
  });
});
