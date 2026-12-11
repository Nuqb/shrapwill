import { describe, expect, it } from 'vitest';
import { emptySnapshot, defaults, fpsOf, type Clip } from '../../types';
import {
  frameAfterRipple,
  timelineBounds,
  snapPlayhead,
  snapDropFrame,
  snapTargets,
  frameAtPointer,
  trimHandleWidth,
  keyframeDiamondLeft,
  keyframeMarkerSize,
  zoomAnchorScroll,
} from './geometry';
import { edgeScrollStep } from './usePlayheadSeek';
import { head } from './constants';

function project() {
  const p = emptySnapshot().project;
  p.tracks[0].clips = [{ id: 'a', start: 0, duration: 2700, props: defaults } as Clip];
  return p;
}
describe('timeline extent and snapping', () => {
  it('counts overlapping removed spans once and maps a marker inside a cut to the join', () => {
    const before = project();
    before.autoRipple = true;
    const clip = before.tracks[0].clips[0];
    before.tracks[0].clips = [10, 15, 60].map((start) => ({
      ...clip,
      id: String(start),
      start,
      duration: 20,
    }));
    const after = project();
    const map = (frame: number) => frameAfterRipple(before, after, { type: 'cut' }, frame);
    expect([5, 20, 50, 70, 100].map(map)).toEqual([5, 10, 25, 35, 55]);
    before.autoRipple = false;
    expect(map(100)).toBe(100);
  });
  it('moves the playhead to the cut after a ripple trim to playhead', () => {
    const before = project();
    const clip = before.tracks[0].clips[0];
    before.tracks[0].clips = [{ ...clip, id: 'a', start: 100, duration: 200 }];
    const startTrim = { type: 'trim_to_playhead', edge: 'left', ripple: true };
    const left = project();
    left.tracks[0].clips = [{ ...clip, id: 'b', start: 100, duration: 140 }];
    expect(frameAfterRipple(before, left, startTrim, 160)).toBe(100);
    expect(frameAfterRipple(before, left, { ...startTrim, ripple: false }, 160)).toBe(160);
    const right = project();
    right.tracks[0].clips = [{ ...clip, id: 'a', start: 100, duration: 60 }];
    const endTrim = { type: 'trim_to_playhead', edge: 'right', ripple: true };
    expect(frameAfterRipple(before, right, endTrim, 160)).toBe(160);
  });
  it('fits a 90 second clip with a small bounded tail at either workspace size', () => {
    for (const width of [900, 1600]) {
      const bounds = timelineBounds(project(), width);
      expect(bounds.length).toBeGreaterThan(90);
      expect(bounds.length).toBeLessThan(96);
      const viewport = width - head - 16;
      expect(bounds.fitZoom * 45 * bounds.length).toBeCloseTo(viewport);
      expect(viewport / (bounds.minZoom * 45)).toBeGreaterThanOrEqual(600);
    }
  });
  it('reduces the extent after deleting content and keeps empty timelines finite', () => {
    const p = project();
    const old = timelineBounds(p, 900);
    p.tracks[0].clips = [];
    const next = timelineBounds(p, 900);
    expect(next.length).toBeLessThan(old.length);
    expect(Number.isFinite(next.minZoom)).toBe(true);
  });
  it('snaps the playhead to either clip edge within eight screen pixels', () => {
    expect(snapPlayhead(project(), 2696, 1)).toBe(2700);
    expect(snapPlayhead(project(), 2690, 1)).toBe(2690);
    expect(snapPlayhead(project(), 3, 1)).toBe(0);
    expect(snapPlayhead(project(), 2690, 0.5)).toBe(2700);
  });
  it('snaps the playhead and drops to keyframes', () => {
    const p = project();
    const fps = fpsOf(p.fps);
    const clip = p.tracks[0].clips[0];
    clip.start = 100;
    clip.props = { ...defaults, keyframes: { gainDb: [{ at: 500 / fps, value: -6 }] } };
    expect(snapPlayhead(p, 603, 1)).toBe(600);
    expect(snapPlayhead(p, 590, 1)).toBe(590);
    expect(snapDropFrame(p, 595, 30, { playhead: 0, ppf: 1 })).toBe(600);
    expect(snapTargets(p, [clip.id])).toEqual([0]);
  });
});

describe('timeline zoom and edge scrolling', () => {
  it('keeps the playhead at the same screen position when zooming', () => {
    // Playhead 300 px into the lane; doubling zoom keeps it 300 px in.
    const scrollLeft = zoomAnchorScroll({
      frame: 600,
      ppf: 1,
      nextPpf: 2,
      scrollLeft: 300,
      lane: 800,
    });
    expect(600 * 2 - scrollLeft).toBe(300);
  });
  it('centres an off-screen playhead when zooming', () => {
    expect(zoomAnchorScroll({ frame: 5000, ppf: 1, nextPpf: 1.5, scrollLeft: 0, lane: 800 })).toBe(
      7100,
    );
    expect(zoomAnchorScroll({ frame: 10, ppf: 1, nextPpf: 1, scrollLeft: 900, lane: 800 })).toBe(0);
  });
  it('scrolls faster the closer a dragged playhead gets to a lane edge', () => {
    const bounds = { left: 0, right: 1000 };
    expect(edgeScrollStep(500, bounds)).toBe(0);
    expect(edgeScrollStep(990, bounds)).toBeGreaterThan(edgeScrollStep(970, bounds));
    expect(edgeScrollStep(1200, bounds)).toBe(24);
    expect(edgeScrollStep(head + 5, bounds)).toBeLessThan(0);
    expect(edgeScrollStep(0, bounds)).toBe(-24);
  });
});

describe('trim handles on narrow clips', () => {
  it('keeps full handles on wide clips and leaves the middle free on narrow ones', () => {
    expect(trimHandleWidth(200)).toBe(6);
    expect(trimHandleWidth(24)).toBe(6);
    expect(trimHandleWidth(16)).toBe(4);
    expect(trimHandleWidth(12)).toBe(3);
  });
  it('drops the handles when a clip is too narrow to trim and move', () => {
    expect(trimHandleWidth(11)).toBe(0);
    expect(trimHandleWidth(3)).toBe(0);
  });
});

describe('snapping library drops', () => {
  const view = { playhead: 400, ppf: 1 };
  it('lands the start or end of the dropped item on the playhead', () => {
    expect(snapDropFrame(project(), 405, 100, view)).toBe(400);
    expect(snapDropFrame(project(), 296, 100, view)).toBe(300);
  });
  it('snaps to clip edges and leaves distant drops alone', () => {
    expect(snapDropFrame(project(), 2704, 100, view)).toBe(2700);
    expect(snapDropFrame(project(), 1000, 100, view)).toBe(1000);
  });
});

describe('zooming at the mouse pointer', () => {
  it('finds the frame under the pointer, accounting for scroll', () => {
    const view = { left: 100, scrollLeft: 50, ppf: 2 };
    expect(frameAtPointer(100 + head + 30, view)).toBe(40);
    expect(frameAtPointer(100 + head - 5, view)).toBeNull();
  });
  it('keeps that frame under the pointer after zooming', () => {
    const view = { left: 0, scrollLeft: 200, ppf: 2 };
    const pointer = head + 150;
    const frame = frameAtPointer(pointer, view)!;
    const lane = 800;
    const scrollLeft = zoomAnchorScroll({ frame, ppf: 2, nextPpf: 4, scrollLeft: 200, lane });
    expect(frameAtPointer(pointer, { left: 0, scrollLeft, ppf: 4 })).toBeCloseTo(frame);
  });
});

describe('keyframe diamonds on clip edges', () => {
  it('draws edge keys fully inside the clip so they can be clicked', () => {
    // 100 frames at 2 px each: a 200 px clip.
    expect(keyframeDiamondLeft(0, 2, 200, 11)).toBe(5.5);
    expect(keyframeDiamondLeft(100, 2, 200, 11)).toBe(194.5);
    expect(keyframeDiamondLeft(50, 2, 200, 11)).toBe(100);
  });
  it('shrinks markers when zoomed out and caps their size when zoomed in', () => {
    expect([0.001, 0.25, 1, 8].map(keyframeMarkerSize)).toEqual([4, 5.5, 11, 14]);
    expect(keyframeDiamondLeft(0, 0.1, 20, 4)).toBe(2);
  });
  it('centres the marker on clips too narrow to contain it', () => {
    expect(keyframeDiamondLeft(2, 2, 8, 11)).toBe(4);
  });
});
