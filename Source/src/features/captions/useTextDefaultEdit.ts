import { useEffect, useState } from 'react';
import { useEditor } from '../../app/EditorContext';
import { readTitleUpdateMode, saveTitleUpdateMode } from '../../services/textTrackDefaults';
import type { StaticTitle, Track } from '../../types';

function appearance(preset: StaticTitle) {
  const { style, fontSize, color, format } = preset.title;
  return JSON.stringify([style, fontSize, color, format, preset.x, preset.y, preset.picture]);
}

export function useTextDefaultEdit(track: Track, saved: StaticTitle, serialized: string) {
  const { edit, notify } = useEditor();
  const [value, setValue] = useState(saved);
  const [pending, setPending] = useState<StaticTitle>();
  useEffect(() => {
    setValue(saved);
    setPending(undefined);
  }, [serialized, track.locked]);

  async function apply(next: StaticTitle, existing: boolean) {
    const result = await edit({
      type: 'set_text_default',
      id: track.id,
      preset: next,
      apply_existing: existing,
    });
    if (!result) setValue(saved);
    return result;
  }

  async function commit(next: StaticTitle) {
    if (track.locked || pending || JSON.stringify(next) === serialized) return;
    setValue(next);
    const mode = readTitleUpdateMode();
    if (
      mode === 'ask' &&
      track.clips.some((clip) => clip.title && !clip.title.template) &&
      appearance(next) !== appearance(saved)
    ) {
      setPending(next);
      return;
    }
    return apply(next, mode === 'existing');
  }

  async function choose(existing: boolean, remember: boolean) {
    if (!pending || track.locked) return;
    setPending(undefined);
    if ((await apply(pending, existing)) && remember) {
      try {
        saveTitleUpdateMode(existing ? 'existing' : 'future');
      } catch {
        notify('The change was applied, but your preference could not be saved.');
      }
    }
  }

  function cancel() {
    setPending(undefined);
    setValue(saved);
  }
  return { value, setValue, commit, pending, choose, cancel };
}
