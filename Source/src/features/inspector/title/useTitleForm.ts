import { useEffect, useRef, useState } from 'react';
import type { Clip, Edit, Title } from '../../../types';
import type { TitleForm } from './TitleFields';

export type TitleDraft = { clipId: string; title: Title };

export function useTitleForm(
  clip: Clip | null,
  disabled: boolean,
  edit: (op: Edit) => Promise<unknown>,
  preview?: (draft: TitleDraft | null) => void,
) {
  const [draft, setDraft] = useState<TitleDraft | null>(null);
  const active = useRef<TitleDraft | null>(null);
  const update = (next: TitleDraft | null) => {
    active.current = next;
    setDraft(next);
    preview?.(next);
  };
  useEffect(() => {
    update(null);
    return () => {
      active.current = null;
      preview?.(null);
    };
  }, [clip?.id, disabled]);
  if (!clip?.title) return null;
  const title = draft?.clipId === clip.id ? draft.title : clip.title;
  const finish = async (operation?: Edit) => {
    const current = active.current;
    try {
      if (operation) await edit(operation);
    } finally {
      if (current && current === active.current) update(null);
    }
  };
  const form: TitleForm = {
    title,
    disabled,
    onChange: (next) => {
      if (!disabled) update({ clipId: clip.id, title: next });
    },
    onCommit: (next) => {
      if (disabled) return;
      const changed = JSON.stringify(next) !== JSON.stringify(clip.title);
      void finish(changed ? { type: 'set_title', id: clip.id, title: next } : undefined);
    },
    align: (align, verticalAnchor) => {
      if (disabled) return;
      void finish({ type: 'align_title', id: clip.id, align, vertical_anchor: verticalAnchor });
    },
  };
  const commitSlot = (slot: string, text: string) => {
    if (disabled) return;
    const changed = clip.title?.template?.slots?.find((item) => item.id === slot)?.text !== text;
    void finish(changed ? { type: 'set_title_slot', id: clip.id, slot, text } : undefined);
  };
  return { form, commitSlot };
}
