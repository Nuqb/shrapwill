import { describe, expect, it } from 'vitest';
import type { Clip, Project, Track } from '../../types';
import { describeLeveling, levelingPlan, trackAudioClips } from './settings';

const clip = (id: string, mediaId: string | null, audioEnabled = true) =>
  ({ id, mediaId, audioEnabled }) as Clip;
const track = (id: string, clips: Clip[]) => ({ id, clips }) as Track;

describe('trackAudioClips', () => {
  const project = {
    assets: [
      { id: 'sound', hasAudio: true },
      { id: 'picture', hasAudio: false },
    ],
    tracks: [
      track('a', [clip('voice', 'sound'), clip('muted', 'sound', false), clip('title', null)]),
      track('b', [clip('still', 'picture'), clip('music', 'sound')]),
    ],
  } as unknown as Project;

  it('returns enabled clips with audible media on the chosen tracks only', () => {
    expect(trackAudioClips(project, ['a']).map((c) => c.id)).toEqual(['voice']);
    expect(trackAudioClips(project, ['a', 'b']).map((c) => c.id)).toEqual(['voice', 'music']);
    expect(trackAudioClips(project, ['missing'])).toEqual([]);
  });
});

describe('levelingPlan', () => {
  const clips = [
    { id: 'mixed', name: 'Mixed' },
    { id: 'loud', name: 'Loud' },
    { id: 'even', name: 'Even' },
    { id: 'silent', name: 'Silent' },
  ] as Clip[];

  it('summarizes the strongest cut and lift of each clip in plain words', () => {
    const rows = levelingPlan(clips, {
      target: -18,
      clips: [
        {
          id: 'mixed',
          typical: -22,
          keys: [
            [0, 4],
            [5, -8.25],
            [9, 0],
          ],
        },
        { id: 'loud', typical: -12, keys: [[0, -6]] },
        { id: 'even', typical: -18.4, keys: [] },
        { id: 'silent', typical: null, keys: [] },
      ],
    });
    expect(rows.map((r) => [r.id, r.cut, r.lift])).toEqual([
      ['mixed', -8.25, 4],
      ['loud', -6, 0],
      ['even', 0, 0],
      ['silent', 0, 0],
    ]);
    expect(rows.map(describeLeveling)).toEqual([
      'Loud parts down 8.3 dB, quiet parts up 4.0 dB',
      'Loud parts down 6.0 dB',
      'Already even',
      'Silent, left as is',
    ]);
  });
});
