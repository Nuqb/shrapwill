import { expect, it } from 'vitest';
import type { CaptionCue } from '../../services/desktop/captions';
import { matchingTracks, speakersOf } from './speakerTracks';

const cue = (id: string, name: string, start: number, end: number): CaptionCue => ({
  start,
  end,
  text: `${name} ${start}`,
  speaker: { id, name },
  style: {} as CaptionCue['style'],
});

it('lists speakers in speaking order with their longest caption as the sample', () => {
  const speakers = speakersOf([
    cue('a', 'Speaker 1', 0, 10),
    cue('b', 'Brox', 10, 20),
    cue('a', 'Speaker 1', 20, 60),
  ]);
  expect(speakers.map((speaker) => [speaker.name, speaker.captions])).toEqual([
    ['Speaker 1', 2],
    ['Brox', 1],
  ]);
  expect(speakers[0].sample).toEqual({ start: 20, end: 60, text: 'Speaker 1 20' });
});

it('starts each speaker on the track with their name, whatever its case', () => {
  const speakers = speakersOf([cue('a', 'Speaker 1', 0, 10), cue('b', 'Brox', 10, 20)]);
  const tracks = [
    { id: 't1', name: 'brox ' },
    { id: 't2', name: 'Guest' },
  ];
  expect(matchingTracks(speakers, tracks)).toEqual({ b: 't1' });
});
