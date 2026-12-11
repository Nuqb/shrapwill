import type { Clip, Project, Track } from '../../types';

export type CaptionSpeaker = { id: string; name: string };
/** One caption clip, as the transcript shows it. */
export type Cue = {
  clip: Clip;
  start: number;
  end: number;
  text: string;
  speaker: CaptionSpeaker;
};
export type CaptionTrack = { track: Track; cues: Cue[]; speakers: CaptionSpeaker[] };

/** Caption tracks from the top of the timeline down, each with its cues in time order. */
export function captionTracks(project: Project): CaptionTrack[] {
  return project.tracks.flatMap((track) => {
    const cues = track.clips
      .flatMap((clip): Cue[] => {
        const speaker = clip.title?.caption;
        if (!clip.title || !speaker) return [];
        return [
          {
            clip,
            start: clip.start,
            end: clip.start + clip.duration,
            text: clip.title.text,
            speaker,
          },
        ];
      })
      .sort((a, b) => a.start - b.start || a.end - b.end);
    return cues.length ? [{ track, cues, speakers: speakersOf(cues) }] : [];
  });
}

/** The id of the transcript that shows every caption track together. */
export const everyTrack = 'all-speakers';

/**
 * Every caption track as one transcript in time order, for projects that keep a track for
 * each speaker. It is locked only when every track is.
 */
export function allSpeakers(tracks: CaptionTrack[]): CaptionTrack | undefined {
  if (tracks.length < 2) return undefined;
  const cues = tracks
    .flatMap((entry) => entry.cues)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  return {
    track: {
      ...tracks[0].track,
      id: everyTrack,
      name: 'All speakers',
      locked: tracks.every((entry) => entry.track.locked),
    },
    cues,
    speakers: speakersOf(cues),
  };
}

/** Whether no voice could be matched to the caption, and nobody has named it since. */
export function isUnsure(speaker: CaptionSpeaker) {
  return speaker.id.endsWith(':unknown') && speaker.name === 'Unassigned';
}

/** Each speaker once, in the order they first speak. */
export function speakersOf(cues: Cue[]): CaptionSpeaker[] {
  const seen = new Map<string, CaptionSpeaker>();
  for (const cue of cues) if (!seen.has(cue.speaker.id)) seen.set(cue.speaker.id, cue.speaker);
  return [...seen.values()];
}

/** The cue showing at `frame`, or the last one before it. */
export function cueAt(cues: Cue[], frame: number): Cue | undefined {
  let low = 0;
  let high = cues.length - 1;
  let found: Cue | undefined;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (cues[middle].start <= frame) {
      found = cues[middle];
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

/** The longest caption of a speaker: the clearest sample of their voice. */
export function longestCue(cues: Cue[], speaker: string): Cue | undefined {
  let best: Cue | undefined;
  for (const cue of cues)
    if (cue.speaker.id === speaker && (!best || cue.end - cue.start > best.end - best.start))
      best = cue;
  return best;
}

/** Timeline time as m:ss.t, or h:mm:ss.t past an hour. */
export function timecode(frame: number, fps: number) {
  const tenths = Math.max(0, Math.floor((frame / fps) * 10));
  const seconds = Math.floor(tenths / 10);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const rest = `${String(seconds % 60).padStart(2, '0')}.${tenths % 10}`;
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}
