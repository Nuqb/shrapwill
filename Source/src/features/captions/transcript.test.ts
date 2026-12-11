import { describe, expect, it } from 'vitest';
import { emptySnapshot, type Clip, type Title } from '../../types';
import {
  allSpeakers,
  captionTracks,
  cueAt,
  everyTrack,
  isUnsure,
  longestCue,
  timecode,
} from './transcript';

function caption(id: string, start: number, duration: number, speaker: string | null): Clip {
  const title = {
    text: `Line ${id}`,
    caption: speaker ? { id: speaker, name: speaker.toUpperCase() } : null,
  } as Title;
  return { id, start, duration, title } as Clip;
}

function project() {
  const p = emptySnapshot().project;
  p.tracks[0].clips = [
    caption('c', 90, 10, 'b'),
    caption('a', 0, 30, 'a'),
    caption('b', 40, 45, 'b'),
    caption('plain', 120, 20, null),
  ];
  return p;
}

describe('caption transcript', () => {
  it('lists only caption tracks, with cues in time order and speakers by first line', () => {
    const tracks = captionTracks(project());
    expect(tracks).toHaveLength(1);
    expect(tracks[0].cues.map((cue) => cue.clip.id)).toEqual(['a', 'b', 'c']);
    expect(tracks[0].speakers).toEqual([
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ]);
  });

  it('finds the cue at the playhead and the longest sample of a voice', () => {
    const { cues } = captionTracks(project())[0];
    expect(cueAt(cues, -1)).toBeUndefined();
    expect(cueAt(cues, 0)?.clip.id).toBe('a');
    expect(cueAt(cues, 35)?.clip.id).toBe('a');
    expect(cueAt(cues, 95)?.clip.id).toBe('c');
    expect(longestCue(cues, 'b')?.clip.id).toBe('b');
    expect(longestCue(cues, 'missing')).toBeUndefined();
  });

  it('formats timeline times for the list', () => {
    expect(timecode(0, 30)).toBe('0:00.0');
    expect(timecode(75 * 30 + 15, 30)).toBe('1:15.5');
    expect(timecode(3_725 * 30, 30)).toBe('1:02:05.0');
  });

  it('counts only unnamed unassigned captions as unsure', () => {
    expect(isUnsure({ id: 'job:unknown', name: 'Unassigned' })).toBe(true);
    expect(isUnsure({ id: 'job:unknown', name: 'Brox' })).toBe(false);
    expect(isUnsure({ id: 'job:0', name: 'Unassigned' })).toBe(false);
  });

  it('joins every caption track into one transcript in time order', () => {
    const p = project();
    const other = { ...p.tracks[0], id: 'second', locked: true };
    other.clips = [caption('z', 35, 4, 'z')];
    p.tracks.push(other);
    const tracks = captionTracks(p);
    expect(allSpeakers(tracks.slice(0, 1))).toBeUndefined();
    const all = allSpeakers(tracks)!;
    expect(all.track.id).toBe(everyTrack);
    expect(all.track.locked).toBe(false);
    expect(all.cues.map((cue) => cue.clip.id)).toEqual(['a', 'z', 'b', 'c']);
    expect(all.speakers.map((speaker) => speaker.id)).toEqual(['a', 'z', 'b']);
  });
});
