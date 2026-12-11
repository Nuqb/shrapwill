import type { CaptionCue } from '../../services/desktop/captions';

/** A detected speaker, with their longest caption as a sample of their voice. */
export type DraftSpeaker = {
  id: string;
  name: string;
  captions: number;
  sample: { start: number; end: number; text: string };
};

/** Each speaker of a caption draft, in the order they first speak. */
export function speakersOf(cues: CaptionCue[]): DraftSpeaker[] {
  const speakers = new Map<string, DraftSpeaker>();
  for (const cue of cues) {
    const sample = { start: cue.start, end: cue.end, text: cue.text };
    const known = speakers.get(cue.speaker.id);
    if (!known) {
      speakers.set(cue.speaker.id, { ...cue.speaker, captions: 1, sample });
      continue;
    }
    known.captions += 1;
    if (cue.end - cue.start > known.sample.end - known.sample.start) known.sample = sample;
  }
  return [...speakers.values()];
}

/** The track each speaker starts on: the one with their name, when there is one. */
export function matchingTracks(speakers: DraftSpeaker[], tracks: { id: string; name: string }[]) {
  const plain = (name: string) => name.trim().toLowerCase();
  const chosen: Record<string, string> = {};
  for (const speaker of speakers) {
    const match = tracks.find((track) => plain(track.name) === plain(speaker.name));
    if (match) chosen[speaker.id] = match.id;
  }
  return chosen;
}
