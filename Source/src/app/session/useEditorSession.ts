import type { EditorState } from '../state/useEditorState';
import { useSnapshotUpdate } from './useSnapshotUpdate';
import { useProjectSave } from './useProjectSave';
import { useEditingCommands } from './useEditingCommands';
import { useUnsavedChanges } from './useUnsavedChanges';
import { useProjectFiles } from './useProjectFiles';
import { useImportFiles } from './useImportFiles';
import { useClipCommands } from './useClipCommands';
import { usePlaybackCommands } from './usePlaybackCommands';
import { usePreviewPreparation } from './usePreviewPreparation';
import { useTimelineSelection } from './useTimelineSelection';
import { useMediaArtwork } from './useMediaArtwork';
export function useEditorSession(state: EditorState) {
  const update = useSnapshotUpdate(state);
  const editing = useEditingCommands({ ...state, ...update });
  const save = useProjectSave({ ...state, ...update, ...editing });
  const unsaved = useUnsavedChanges({ ...state, ...save, ...editing });
  const files = useProjectFiles({ ...state, ...update, ...unsaved });
  useMediaArtwork(state);
  return {
    ...update,
    ...editing,
    ...save,
    ...unsaved,
    ...files,
    ...useImportFiles(state),
    ...useClipCommands({ ...state, ...editing }),
    ...usePlaybackCommands(state),
    ...useTimelineSelection(state),
    ...usePreviewPreparation(state),
  };
}
export type EditorSession = ReturnType<typeof useEditorSession>;
