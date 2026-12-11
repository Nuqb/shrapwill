import { useEffect, useState } from 'react';
import { useEditor } from '../../app/EditorContext';
import { desktop } from '../../services/desktop/client';
import {
  captionVoices,
  dismissCaptionVoice,
  nameCaptionVoice,
  titleLibraryChanged,
  type VoiceAnswer,
  type VoicePrompt,
} from '../../services/desktop/captions';
import type { CaptionSpeaker, CaptionTrack } from './transcript';

/** An unnamed voice that still has captions on the timeline. */
export type SpeakerPrompt = VoicePrompt & { track: CaptionTrack; speaker: CaptionSpeaker };

/**
 * Asks who is speaking for voices no saved profile clearly matched. `heard` changes
 * when a generation leaves new voices to name.
 */
export function useVoicePrompts(tracks: CaptionTrack[], heard: number) {
  const { update, notify } = useEditor();
  const [voices, setVoices] = useState<VoicePrompt[]>([]);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    const load = () =>
      void captionVoices().then(
        (result) => active && setVoices(result),
        () => active && setVoices([]),
      );
    load();
    window.addEventListener(titleLibraryChanged, load);
    return () => {
      active = false;
      window.removeEventListener(titleLibraryChanged, load);
    };
  }, [heard, version]);
  const prompts = voices.flatMap((voice): SpeakerPrompt[] => {
    for (const track of tracks) {
      const speaker = track.speakers.find((item) => item.id === voice.id);
      if (speaker) return [{ ...voice, track, speaker }];
    }
    return [];
  });
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      notify(String(error));
    } finally {
      setBusy(false);
      setVersion((value) => value + 1);
    }
  }
  return {
    prompts,
    busy,
    name: (prompt: SpeakerPrompt, answer: VoiceAnswer) =>
      run(async () => {
        update(await nameCaptionVoice(prompt.id, prompt.track.track.id, answer));
        notify('Speaker named. Shrapwill will use this voice sample to recognise them.');
      }),
    dismiss: (prompt: SpeakerPrompt) => run(() => dismissCaptionVoice(prompt.id)),
  };
}
