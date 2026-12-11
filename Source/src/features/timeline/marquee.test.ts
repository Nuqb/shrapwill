import { describe, expect, it } from 'vitest';
import { emptySnapshot, type Clip } from '../../types';
import { clipsInMarquee, marqueeBox, mergeSelection } from './marquee';
import { clipInset, head, rowHeight, rulerHeight } from './constants';

function tracks() {
  const project = emptySnapshot().project;
  const clip = (id: string, start: number, duration: number) => ({ id, start, duration }) as Clip;
  project.tracks[0].clips = [clip('a', 0, 10), clip('b', 30, 10)];
  project.tracks[1].clips = [clip('c', 5, 10)];
  return project.tracks;
}
/** Content y at the middle of a track's clips. */
const rowMiddle = (index: number) => rulerHeight + index * rowHeight + rowHeight / 2;

describe('timeline box selection', () => {
  it('uses compact and resized track bounds when selecting the lane below', () => {
    const all = tracks();
    for (const clip of all[0].clips) clip.title = { text: 'Caption' } as NonNullable<Clip['title']>;
    const box = { left: head + 11, top: rulerHeight + 44, width: 2, height: 2 };
    expect(clipsInMarquee(all, box, 2)).toEqual(['c']);
    expect(clipsInMarquee(all, box, 2, { [all[0].id]: 96 })).toEqual(['a']);
  });
  it('normalizes corners dragged in any direction and keeps clear of the headers', () => {
    expect(marqueeBox({ x: 300, y: 200 }, { x: 200, y: 100 })).toEqual({
      left: 200,
      top: 100,
      width: 100,
      height: 100,
    });
    expect(marqueeBox({ x: 10, y: 50 }, { x: head + 20, y: 60 })).toMatchObject({
      left: head,
      width: 20,
    });
  });

  it('selects clips the box touches across tracks', () => {
    const box = marqueeBox({ x: head + 2, y: rowMiddle(0) }, { x: head + 12, y: rowMiddle(1) });
    expect(clipsInMarquee(tracks(), box, 2)).toEqual(['a', 'c']);
  });

  it('ignores clips outside the box and the gap between clip and row edge', () => {
    const all = tracks();
    const gap = marqueeBox(
      { x: head, y: rulerHeight },
      { x: head + 200, y: rulerHeight + clipInset },
    );
    expect(clipsInMarquee(all, gap, 2)).toEqual([]);
    const right = marqueeBox({ x: head + 50, y: rowMiddle(0) }, { x: head + 55, y: rowMiddle(0) });
    expect(clipsInMarquee(all, right, 2)).toEqual([]);
  });

  it('skips locked tracks', () => {
    const all = tracks();
    all[1].locked = true;
    const box = marqueeBox({ x: head, y: rowMiddle(0) }, { x: head + 200, y: rowMiddle(1) });
    expect(clipsInMarquee(all, box, 2)).toEqual(['a', 'b']);
  });

  it('adds boxed clips to an earlier selection once', () => {
    expect(mergeSelection(['a', 'x'], ['a', 'c'])).toEqual(['a', 'x', 'c']);
  });
});

describe('timeline box selection below keyframe rows', () => {
  it('skips the height of keyframe rows drawn under a track', () => {
    const all = tracks();
    const box = { left: head + 11, top: rowMiddle(1) + 48, width: 2, height: 2 };
    expect(clipsInMarquee(all, box, 2)).toEqual([]);
    expect(clipsInMarquee(all, box, 2, {}, { [all[0].id]: 48 })).toEqual(['c']);
  });
});
