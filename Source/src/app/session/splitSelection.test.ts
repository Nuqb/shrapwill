import { describe, expect, it } from 'vitest';
import { emptySnapshot, type Clip, type Snapshot } from '../../types';
import { rightPiecesAfterSplit } from './splitSelection';

const clip = (id: string, start: number, duration: number) => ({ id, start, duration }) as Clip;

function snapshot(tracks: Clip[][]): Snapshot {
  const snap = emptySnapshot();
  const template = snap.project.tracks[0];
  snap.project.tracks = tracks.map((clips, i) => ({ ...template, id: `t${i}`, clips }));
  return snap;
}

describe('rightPiecesAfterSplit', () => {
  it('selects the new piece after the cut for each split clip', () => {
    const before = snapshot([[clip('a', 0, 100)], [clip('b', 20, 80)]]);
    const after = snapshot([
      [clip('a', 0, 50), clip('a2', 50, 50)],
      [clip('b', 20, 30), clip('b2', 50, 50)],
    ]);
    expect(rightPiecesAfterSplit(before, after, ['a', 'b'], 50)).toEqual(['a2', 'b2']);
  });

  it('ignores existing clips at the cut and tracks that were not split', () => {
    const before = snapshot([[clip('a', 0, 50), clip('c', 50, 20)], [clip('b', 0, 100)]]);
    const after = snapshot([
      [clip('a', 0, 50), clip('c', 50, 20)],
      [clip('b', 0, 50), clip('b2', 50, 50)],
    ]);
    expect(rightPiecesAfterSplit(before, after, ['a'], 50)).toEqual([]);
  });
});
