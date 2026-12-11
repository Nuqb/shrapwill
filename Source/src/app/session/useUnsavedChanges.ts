import { useCallback } from 'react';
import { confirmLeavingDraft } from '../../services/desktop/agentDraft';
import type { EditorState } from '../state/useEditorState';
import type { useProjectSave } from './useProjectSave';
import type { useEditingCommands } from './useEditingCommands';
type UnsavedContext = EditorState &
  ReturnType<typeof useProjectSave> &
  Pick<ReturnType<typeof useEditingCommands>, 'finishTitleEdits'>;
async function safeToLeaveOperation(ctx: UnsavedContext, closing = false): Promise<boolean> {
  const { setPlaying, setLeavePrompt, setLeaveBusy, setLeaveError, leavePending, ref } = ctx;
  if (!(await confirmLeavingDraft())) return false;
  try {
    const edited = await ctx.finishTitleEdits();
    if (!(edited ?? ref.current.snap).dirty) return true;
  } catch (error) {
    ctx.notify(String(error));
    return false;
  }
  if (leavePending.current) return false;
  let resolve!: (allow: boolean) => void;
  const promise = new Promise<boolean>((done) => {
    resolve = done;
  });
  leavePending.current = { promise, resolve };
  setPlaying(false);
  setLeaveBusy(false);
  setLeaveError('');
  setLeavePrompt({ closing, projectName: ref.current.snap.project.name });
  return promise;
}
function finishLeaveOperation(ctx: UnsavedContext, allow: boolean) {
  const { setLeavePrompt, setLeaveError, leavePending } = ctx;
  const request = leavePending.current;
  leavePending.current = null;
  setLeavePrompt(null);
  setLeaveError('');
  request?.resolve(allow);
}
async function saveBeforeLeavingOperation(ctx: UnsavedContext) {
  const { setLeaveBusy, setLeaveError, save } = ctx;
  setLeaveBusy(true);
  setLeaveError('');
  try {
    if (await save()) {
      finishLeaveOperation(ctx, true);
    } else setLeaveError('The project was not saved. Try again, or keep editing.');
  } finally {
    setLeaveBusy(false);
  }
}
export function useUnsavedChanges(ctx: UnsavedContext) {
  const safeToLeave = useCallback((closing = false) => safeToLeaveOperation(ctx, closing), []);
  const finishLeave = (allow: boolean) => finishLeaveOperation(ctx, allow);
  const saveBeforeLeaving = () => saveBeforeLeavingOperation(ctx);
  return { safeToLeave, finishLeave, saveBeforeLeaving };
}
