import type { EditorState } from '../../../app/state/useEditorState';
import type { DraftReview } from '../../../services/desktop/agentDraft';

/**
 * The editor state the panels draw: the user's own, or while reviewing, the agent's
 * proposal. Undo and the saved state stay the user's; the proposal cannot be undone.
 */
export function reviewedState(state: EditorState, review: DraftReview | null): EditorState {
  if (!review) return state;
  const snap = {
    ...review.snapshot,
    dirty: state.snap.dirty,
    canUndo: false,
    canRedo: false,
  };
  return { ...state, snap };
}
