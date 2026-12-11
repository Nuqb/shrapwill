import { useCallback, useRef } from 'react';
import { finishProjectText } from '../../features/fields/projectText';
import { call } from '../../bridge';
import { type Snapshot, type Edit } from '../../types';
import type { EditorState } from '../state/useEditorState';
import type { useSnapshotUpdate } from './useSnapshotUpdate';
import { frameAfterRipple } from '../../features/timeline/geometry';
type EditContext = EditorState & ReturnType<typeof useSnapshotUpdate>;
function followRipple(ctx: EditContext, before: Snapshot, after: Snapshot, operation: Edit) {
  if (ctx.projectId.current !== after.project.id || ctx.revision.current > after.revision) return;
  const frame = ctx.ref.current.frame;
  const next = frameAfterRipple(before.project, after.project, operation, frame);
  if (next === frame) return;
  ctx.setPlaying(false);
  ctx.setFrame(next);
  ctx.timelineControls.current?.revealFrame(next);
}
async function editOperation(ctx: EditContext, operation: Edit) {
  const { notify, update } = ctx;
  const before = ctx.ref.current.snap;
  try {
    const s = await call<Snapshot>('edit', { operation });
    update(s);
    followRipple(ctx, before, s, operation);
    return s;
  } catch (e) {
    notify(String(e));
    return undefined;
  }
}
async function historyOperation(ctx: EditContext, direction: string) {
  const { notify, update } = ctx;
  try {
    update(await call<Snapshot>('history', { direction }));
  } catch (e) {
    notify(String(e));
  }
}
export function useEditingCommands(ctx: EditContext) {
  const { notify, update } = ctx;
  const pendingTitles = useRef(new Set<Promise<Snapshot | undefined>>());
  const edit = useCallback(
    (operation: Edit) => {
      const result = editOperation(ctx, operation);
      if (
        operation.type === 'set_title' ||
        operation.type === 'set_title_slot' ||
        operation.type === 'align_title' ||
        operation.type === 'set_text_default'
      ) {
        pendingTitles.current.add(result);
        void result.finally(() => pendingTitles.current.delete(result));
      }
      return result;
    },
    [update, notify],
  );
  const finishTitleEdits = useCallback(async () => {
    finishProjectText();
    const results = await Promise.all(pendingTitles.current);
    if (results.some((snapshot) => !snapshot)) throw Error('The text edit could not be applied.');
    return results.at(-1);
  }, []);
  const history = useCallback(
    (direction: string) => historyOperation(ctx, direction),
    [update, notify],
  );
  return {
    edit,
    finishTitleEdits,
    history,
    followCut: (before: Snapshot, after: Snapshot) =>
      followRipple(ctx, before, after, { type: 'cut' }),
  };
}
