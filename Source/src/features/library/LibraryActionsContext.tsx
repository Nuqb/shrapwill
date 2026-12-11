import { createContext, useContext, useMemo, useRef, type ReactNode } from 'react';
import { useEditor, type EditorController } from '../../app/EditorContext';

const actionNames = [
  'applyVideoEffect',
  'previewVideoEffect',
  'addEffectLayer',
  'applyTransition',
  'previewTransition',
  'applyFilter',
  'previewFilter',
  'addSticker',
  'previewTitle',
  'addTitle',
  'previewContentMedia',
  'addContentMedia',
] as const;
type ActionName = (typeof actionNames)[number];
type DisplayedState = Pick<EditorController, 'selectedClip' | 'presetTuning' | 'titlePreset'>;
export type LibraryActions = Pick<EditorController, ActionName> & DisplayedState;

const LibraryActionsContext = createContext<LibraryActions | null>(null);

/**
 * Editor actions and the few values library cards display. The editor context changes on
 * every render (including each playback frame); this value changes only when what the
 * cards show changes, so hundreds of tiles are not re-rendered while the player runs.
 */
export function LibraryActionsProvider({ children }: { children: ReactNode }) {
  const editor = useEditor();
  const latest = useRef(editor);
  latest.current = editor;
  const actions = useMemo(
    () =>
      Object.fromEntries(
        actionNames.map((name) => [
          name,
          (...args: unknown[]) =>
            (latest.current[name] as (...values: unknown[]) => unknown)(...args),
        ]),
      ) as Pick<EditorController, ActionName>,
    [],
  );
  const { selectedClip, presetTuning, titlePreset } = editor;
  const value = useMemo(
    () => ({ ...actions, selectedClip, presetTuning, titlePreset }),
    [actions, selectedClip, presetTuning, titlePreset],
  );
  return <LibraryActionsContext.Provider value={value}>{children}</LibraryActionsContext.Provider>;
}

export function useLibraryActions() {
  const value = useContext(LibraryActionsContext);
  if (!value) throw Error('Library cards require LibraryActionsProvider');
  return value;
}
