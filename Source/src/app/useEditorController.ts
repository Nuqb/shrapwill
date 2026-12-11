import { useEditorState } from './state/useEditorState';
import { useEditorSession } from './session/useEditorSession';
import { useEditorModel } from './useEditorModel';
import { createEditorActions } from './actions';
import { createActionDispatcher } from './commands';
import { useEditorLifecycle } from './lifecycle/useEditorLifecycle';
import { useAppUpdates } from '../features/updates/useAppUpdates';
import { useAgentReview } from '../features/assistant/review/useAgentReview';
import { reviewedState } from '../features/assistant/review/reviewedState';
export function useEditorController() {
  const state = useEditorState();
  const session = useEditorSession(state);
  const agentReview = useAgentReview({ ...state, ...session });
  // While reviewing, the panels show the agent's proposal instead of the user's project.
  const shown = reviewedState(state, agentReview.review);
  const model = useEditorModel(shown);
  const updates = useAppUpdates({ ...state, ...session });
  const actions = createEditorActions({ ...state, ...session, ...model });
  const editor = { ...state, ...session, ...model, ...actions, ...updates, snap: shown.snap };
  const runAction = createActionDispatcher(editor);
  state.dispatch.current = runAction;
  useEditorLifecycle(editor);
  return { ...editor, agentReview, runAction };
}
