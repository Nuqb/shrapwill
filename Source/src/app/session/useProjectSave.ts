import { useCallback } from 'react';
import { call, saveProjectPath } from '../../bridge';
import { type Snapshot } from '../../types';
import type { EditorState } from '../state/useEditorState';
import type { useSnapshotUpdate } from './useSnapshotUpdate';
import type { useEditingCommands } from './useEditingCommands';
type SaveContext = EditorState &
  ReturnType<typeof useSnapshotUpdate> &
  Pick<ReturnType<typeof useEditingCommands>, 'finishTitleEdits'>;
export function useProjectSave(ctx: SaveContext) {
  const { ref, notify, update, finishTitleEdits } = ctx;
  const save = useCallback(
    async (as = false) => {
      try {
        await finishTitleEdits();
        let path = as ? null : ref.current.snap.path;
        if (!path) path = await saveProjectPath(ref.current.snap.project.name);
        if (!path) return false;
        update(await call<Snapshot>('save', { path }));
        notify('Project saved');
        return true;
      } catch (e) {
        notify(String(e));
        return false;
      }
    },
    [update, notify, finishTitleEdits],
  );
  return { save };
}
