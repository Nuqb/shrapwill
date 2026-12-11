import { describe, expect, it } from 'vitest';
import { defaults, emptySnapshot, fpsOf, type Clip } from '../../types';
import type { Gesture } from '../../timelineGesture';
import { snapDelta, snapMove } from './clipGesture';

function setup() {
  const project = emptySnapshot().project;
  const clip = (id: string, start: number, duration: number) =>
    ({ id, start, duration, link: null, props: defaults }) as Clip;
  // A selected run a..c, with an unselected clip x ending at 100 before it.
  project.tracks[0].clips = [clip('x', 0, 100), clip('a', 130, 20), clip('b', 150, 20)];
  project.tracks[0].clips.push(clip('c', 170, 20));
  const gesture: Gesture = {
    id: 'b',
    edge: 'move',
    startX: 0,
    delta: 0,
    track: project.tracks[0].id,
    sourceTrack: project.tracks[0].id,
    origin: project.tracks[0].clips[2],
    ids: ['b', 'a', 'c'],
  };
  return { project, gesture };
}

describe('snapping while dragging clips', () => {
  it('snaps a selected group by its outer edge, not only the grabbed clip', () => {
    const { project, gesture } = setup();
    const latest = { project, snap: true, frame: 1000 };
    // Dragging left by 27 leaves a's start 3 frames from x's end; it snaps to touch.
    expect(snapDelta(latest, gesture, ['a', 'b', 'c'], { pixels: 1, delta: -27 })).toBe(-30);
  });

  it('leaves the drag alone when snapping is off or nothing is close', () => {
    const { project, gesture } = setup();
    const ids = ['a', 'b', 'c'];
    expect(
      snapDelta({ project, snap: false, frame: 1000 }, gesture, ids, { pixels: 1, delta: -27 }),
    ).toBe(-27);
    expect(
      snapDelta({ project, snap: true, frame: 1000 }, gesture, ids, { pixels: 1, delta: -15 }),
    ).toBe(-15);
  });
});

describe('snap guide', () => {
  it('marks the clip edge on another track that the drag snapped to', () => {
    const { project, gesture } = setup();
    project.tracks[1].clips = [
      { id: 'y', start: 0, duration: 60, link: null, props: defaults } as Clip,
    ];
    const latest = { project, snap: true, frame: 1000 };
    // Moving b alone left by 88 puts its start 2 frames from y's end on the other track.
    const result = snapMove(latest, gesture, ['b'], { pixels: 1, delta: -88 });
    expect(result).toEqual({ delta: -90, guide: 60 });
  });

  it('shows no guide for the playhead or when nothing snaps', () => {
    const { project, gesture } = setup();
    const ids = ['a', 'b', 'c'];
    expect(
      snapMove({ project, snap: true, frame: 125 }, gesture, ids, { pixels: 1, delta: -3 }),
    ).toEqual({ delta: -5, guide: null });
    expect(
      snapMove({ project, snap: true, frame: 1000 }, gesture, ids, { pixels: 1, delta: -15 }),
    ).toEqual({ delta: -15, guide: null });
  });
});

describe('snapping to keyframes', () => {
  it('snaps a dragged clip edge to a keyframe on a clip that stays put', () => {
    const { project, gesture } = setup();
    const fps = fpsOf(project.fps);
    const y = { id: 'y', start: 0, duration: 200, link: null } as Clip;
    y.props = { ...defaults, keyframes: { opacity: [{ at: 40 / fps, value: 1 }] } };
    project.tracks[1].clips = [y];
    // Moving b alone left by 108 puts its start 2 frames from y's key at frame 40.
    const result = snapMove({ project, snap: true, frame: 1000 }, gesture, ['b'], {
      pixels: 1,
      delta: -108,
    });
    expect(result).toEqual({ delta: -110, guide: 40 });
  });
});
