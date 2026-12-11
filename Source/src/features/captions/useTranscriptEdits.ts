import { useMemo } from 'react';
import { useEditor } from '../../app/EditorContext';
import {
  saveCaptionVoice,
  teachCaptionVoice,
  type VoiceProfile,
} from '../../services/desktop/captions';
import {
  everyTrack,
  longestCue,
  type CaptionSpeaker,
  type CaptionTrack,
  type Cue,
} from './transcript';

/** Transcript changes, each one undoable edit on the timeline's caption clips. */
export function useTranscriptEdits(entry: CaptionTrack | undefined, profiles: VoiceProfile[]) {
  const { edit, notify } = useEditor();
  const trackId = entry?.track.id;
  // Stable while the track is unchanged, so transcript rows skip needless renders.
  return useMemo(() => {
    function setTitle(cue: Cue, patch: { text?: string; caption?: CaptionSpeaker }) {
      if (!cue.clip.title) return;
      return edit({ type: 'set_title', id: cue.clip.id, title: { ...cue.clip.title, ...patch } });
    }
    /** A caption given to a saved voice is a confirmed sample of it, so the voice learns. */
    async function teach(cue: Cue, change: unknown) {
      try {
        await change;
        const name = await teachCaptionVoice(cue.clip.id);
        if (name) notify(`${name}’s voice profile learned from this caption.`);
      } catch {
        // Learning is a bonus: the caption itself is already corrected.
      }
    }
    return {
      /** Changes a caption's words; empty captions are refused. */
      text(cue: Cue, value: string) {
        if (value === cue.text) return true;
        if (!value.trim()) {
          notify('Enter some text, or delete the caption on the timeline.');
          return false;
        }
        void setTitle(cue, { text: value });
        return true;
      },
      /** Says another speaker on this track spoke this caption. */
      assign(cue: Cue, speaker: CaptionSpeaker) {
        if (speaker.id === cue.speaker.id) return;
        const change = setTitle(cue, { caption: speaker });
        if (speaker.id.startsWith('voice:')) void teach(cue, change);
        else void change;
      },
      /**
       * Renames a speaker on every caption of the track, or of every track in the
       * transcript of all speakers. A saved voice's name makes the speaker that person.
       */
      rename(speaker: CaptionSpeaker, name: string) {
        const value = name.trim();
        if (!trackId || !value || value === speaker.name) return;
        const relabel = (to: CaptionSpeaker) =>
          edit({
            type: 'set_caption_speaker',
            track_id: trackId === everyTrack ? '' : trackId,
            from: speaker.id,
            speaker: to,
          });
        // Their longest caption is the clearest sample of the voice being named.
        const sample = entry && longestCue(entry.cues, speaker.id);
        const saved = profiles.find(
          (profile) => profile.name.toLowerCase() === value.toLowerCase(),
        );
        if (saved) {
          const change = relabel({ id: `voice:${saved.id}`, name: saved.name });
          if (sample) void teach(sample, change);
          return;
        }
        void (async () => {
          try {
            if (!sample) throw Error('This speaker has no captions to save a voice from.');
            const profile = await saveCaptionVoice(sample.clip.id, value);
            await relabel({ id: `voice:${profile.id}`, name: profile.name });
            notify(`${profile.name} was saved as a voice profile.`);
          } catch (problem) {
            // The name still applies when the voice could not be sampled.
            await relabel({ id: speaker.id, name: value });
            notify(`Renamed to ${value}, without a voice profile: ${String(problem)}`);
          }
        })();
      },
    };
  }, [edit, notify, trackId, profiles, entry]);
}
