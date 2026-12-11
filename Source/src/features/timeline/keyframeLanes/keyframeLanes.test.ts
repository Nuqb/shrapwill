import { describe, expect, it } from 'vitest';
import { emptySnapshot, type Clip, type Keyframe } from '../../../types';
import { moveKey, moveSegment } from './drag';
import { graphPath, topSpeed, valueRange } from './graph';
import { keyframeRowHeight, keyframeRowsFor, rowsBelow } from './layout';

const keys: Keyframe[] = [
  { at: 0, value: 0 },
  { at: 1, value: 10 },
  { at: 2, value: 5 },
];
const clip = { fps: 25, length: 4 };

describe('keyframe row dragging', () => {
  it('snaps a key to frames and keeps it between its neighbours', () => {
    expect(moveKey(keys, 1, { at: 1.013 }, clip)[1].at).toBeCloseTo(1.0);
    expect(moveKey(keys, 1, { at: 5 }, clip)[1].at).toBeCloseTo(1.96);
    expect(moveKey(keys, 0, { at: -1, value: 3 }, clip)[0]).toEqual({ at: 0, value: 3 });
  });
  it('moves a whole change and stops at the clip end', () => {
    const moved = moveSegment(keys, 1, 10, clip);
    expect(moved.map((k) => k.at)).toEqual([0, 3, 4]);
    expect(moveSegment(keys, 1, -10, clip)[1].at).toBeCloseTo(0.04);
  });
});

describe('keyframe graphs', () => {
  it('scales to the values reached and never to a zero span', () => {
    expect(valueRange(keys, 2)).toEqual({ low: 0, high: 10 });
    expect(valueRange([{ at: 0, value: 3 }], 2)).toEqual({ low: 2, high: 4 });
  });
  it('samples only the visible pixels', () => {
    const path = graphPath(keys, { from: 30, to: 36, pps: 30, height: 52 }, 'value', {
      low: 0,
      high: 10,
    });
    expect(path.split('L')).toHaveLength(3);
    expect(path.startsWith('M30.0,')).toBe(true);
    expect(topSpeed(keys, 2)).toBeCloseTo(10, 0);
  });
});

describe('keyframe row layout', () => {
  it('shows rows for the selected keyed clip, or for every keyed clip when kept on', () => {
    const project = emptySnapshot().project;
    const keyed = {
      id: 'k',
      props: { keyframes: { opacity: keys, scale: keys } },
    } as unknown as Clip;
    const other = { id: 'o', props: { keyframes: { x: keys } } } as unknown as Clip;
    project.tracks[0].clips = [keyed, { id: 'plain', props: {} } as Clip];
    project.tracks[1].clips = [other];
    expect(keyframeRowsFor(project, ['k'], 'diamonds', true)).toEqual([]);
    expect(
      keyframeRowsFor(project, ['k', 'plain'], 'bars', false)[0].clips.map((c) => c.id),
    ).toEqual(['k']);
    expect(keyframeRowsFor(project, ['plain'], 'bars', false)).toEqual([]);
    const [rows] = keyframeRowsFor(project, ['k'], 'value', false);
    expect(rows.properties).toEqual(['scale', 'opacity']);
    expect(rows.height).toBe(2 * keyframeRowHeight('value'));
    expect(rowsBelow([rows])).toEqual({ [project.tracks[0].id]: rows.height });
    const always = keyframeRowsFor(project, [], 'bars', true);
    expect(always.map((r) => [r.track.id, r.clips.map((c) => c.id), r.properties])).toEqual([
      [project.tracks[0].id, ['k'], ['scale', 'opacity']],
      [project.tracks[1].id, ['o'], ['x']],
    ]);
  });
});
