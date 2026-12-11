import { describe, expect, it } from 'vitest';
import type { CaptionDraft, StaticTitle } from '../../services/desktop/captions';
import { captionCues } from './captionCues';

const plain = { seconds: 5, x: 0, y: 0 } as StaticTitle;
const voice = { seconds: 5, x: 0.3, y: 0 } as StaticTitle;

describe('caption cues from a draft', () => {
  it('labels recognised voices with their profile style and others with a number', () => {
    const draft: CaptionDraft = {
      lines: [
        { start: 0, end: 10, text: 'Hi', speaker: 0 },
        { start: 10, end: 20, text: 'Hello', speaker: 1 },
        { start: 20, end: 30, text: 'Both', speaker: null },
      ],
      speakers: [
        { index: 0, id: 'voice:alex', name: 'Alex', style: voice },
        { index: 1, id: 'job:1', name: 'Speaker 2', style: null },
      ],
    };
    const cues = captionCues(draft, 'job', plain);
    expect(cues.map((cue) => [cue.speaker.id, cue.speaker.name, cue.style])).toEqual([
      ['voice:alex', 'Alex', voice],
      ['job:1', 'Speaker 2', plain],
      ['job:unknown', 'Unassigned', plain],
    ]);
  });
});
