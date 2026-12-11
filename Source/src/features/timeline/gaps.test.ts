import { describe, expect, it } from 'vitest';
import { emptySnapshot, type Clip } from '../../types';
import { closeGapEdit, gapAt } from './gaps';

function track() {
  const t = emptySnapshot().project.tracks[0];
  const clip = (id: string, start: number, duration: number) => ({ id, start, duration }) as Clip;
  t.clips = [clip('b', 100, 50), clip('a', 20, 30), clip('c', 200, 10)];
  return t;
}

describe('timeline gaps', () => {
  it('finds the empty stretch between the clips around a frame', () => {
    const t = track();
    expect(gapAt(t, 60)).toEqual({ track: t.id, start: 50, end: 100 });
    expect(gapAt(t, 150)).toEqual({ track: t.id, start: 150, end: 200 });
    expect(gapAt(t, 5)).toEqual({ track: t.id, start: 0, end: 20 });
  });

  it('has no gap on a clip, after the last clip, or on a locked track', () => {
    const t = track();
    expect(gapAt(t, 30)).toBeNull();
    expect(gapAt(t, 250)).toBeNull();
    t.locked = true;
    expect(gapAt(t, 60)).toBeNull();
  });

  it('closes a gap by moving every later clip left by its length', () => {
    const t = track();
    expect(closeGapEdit(t, { track: t.id, start: 50, end: 100 })).toEqual({
      type: 'move',
      ids: ['b', 'c'],
      delta: -50,
    });
  });
});
