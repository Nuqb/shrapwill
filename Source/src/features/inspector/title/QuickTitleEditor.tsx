import { createContext, useContext, useState, type ReactNode } from 'react';
import { useEditor } from '../../../app/EditorContext';
import type { Title } from '../../../types';
import { QuickTitlePopover } from './QuickTitlePopover';

/**
 * Where a title text edit opens: a popup at the clicked screen point, or typed over the player
 * text. Layered titles have several text slots, so they always use the popup.
 */
export type TitleEditAnchor =
  | { kind: 'popover'; x: number; y: number }
  | { kind: 'inline'; x: number; y: number; box: InlineTitleBox };

/** The title's text box in canvas pixels, measured from the frame centre. */
export type InlineTitleBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  /** Rendered size of one 1080p title pixel, in canvas pixels. */
  scale: number;
};

/** An in-place edit of one title's words in the player. */
export type InlineTitleSession = {
  clipId: string;
  title: Title;
  box: InlineTitleBox;
  save: (text: string) => void;
  cancel: () => void;
};

const OpenTitleEditor = createContext<((id: string, at: TitleEditAnchor) => void) | null>(null);
const InlineTitleEdit = createContext<InlineTitleSession | null>(null);
export const useOpenTitleEditor = () => useContext(OpenTitleEditor);
export const useInlineTitleEdit = () => useContext(InlineTitleEdit);

type Target = { project: string; clip: string; at: TitleEditAnchor };

export function TitleEditorProvider({ children }: { children: ReactNode }) {
  const { p, edit, setPlaying, selectClips, setTitleDraft } = useEditor();
  const [target, setTarget] = useState<Target>();
  const track =
    target?.project === p.id && p.tracks.find((t) => t.clips.some((c) => c.id === target.clip));
  const clip = track && !track.locked && track.clips.find((c) => c.id === target?.clip);
  const title = clip ? clip.title : undefined;
  function open(id: string, at: TitleEditAnchor) {
    setPlaying(false);
    selectClips([id]);
    setTarget({ project: p.id, clip: id, at });
  }
  const close = () => setTarget(undefined);
  const save = async (next: Title) => {
    if (!clip || JSON.stringify(next) === JSON.stringify(clip.title)) return true;
    return Boolean(await edit({ type: 'set_title', id: clip.id, title: next }));
  };
  const inline =
    clip && title && target?.at.kind === 'inline' && !title.template
      ? {
          clipId: clip.id,
          title,
          box: target.at.box,
          save: (text: string) => {
            const next = { ...title, text };
            // Keeps the new words on screen until the saved title has rendered.
            setTitleDraft({ clipId: clip.id, title: next });
            void save(next).finally(close);
          },
          cancel: close,
        }
      : null;
  return (
    <OpenTitleEditor.Provider value={open}>
      <InlineTitleEdit.Provider value={inline}>
        {children}
        {clip && title && target && !inline && (
          <QuickTitlePopover
            key={clip.id}
            title={title}
            x={target.at.x}
            y={target.at.y}
            close={close}
            save={save}
          />
        )}
      </InlineTitleEdit.Provider>
    </OpenTitleEditor.Provider>
  );
}
