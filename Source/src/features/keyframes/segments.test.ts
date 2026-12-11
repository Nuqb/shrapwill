import { describe, expect, it } from 'vitest';
import type { Keyframes } from '../../types';
import {
  applyCurveToAll,
  editSegment,
  removeSegment,
  reverseSegment,
  setSegmentCurve,
} from './segments';

const zoom = (): Keyframes => ({
  scale: [
    { at: 0, value: 1, ease: 'easeIn' },
    { at: 1, value: 1.5 },
    { at: 2, value: 1.2 },
  ],
});

describe('keyframe segments', () => {
  it('names drawn handles after a matching preset and keeps others as custom', () => {
    const preset = setSegmentCurve(zoom(), 'scale', 0, [0, 0, 0.58, 1]);
    expect(preset?.scale?.[0]).toEqual({ at: 0, value: 1, ease: 'easeOut' });
    const drawn = setSegmentCurve(zoom(), 'scale', 1, [0.2, 0.9, 0.3, 1]);
    expect(drawn?.scale?.[1]).toEqual({
      at: 1,
      value: 1.5,
      ease: 'custom',
      curve: [0.2, 0.9, 0.3, 1],
    });
    expect(setSegmentCurve(zoom(), 'scale', 0, '')?.scale?.[0]).toEqual({ at: 0, value: 1 });
  });

  it('copies a curve onto every change of the property but not onto the last key', () => {
    const all = applyCurveToAll(zoom(), 'scale', 0)!.scale!;
    expect(all.map((k) => k.ease)).toEqual(['easeIn', 'easeIn', undefined]);
  });

  it('reverses a change by swapping values and mirroring its timing', () => {
    const reversed = reverseSegment(zoom(), 'scale', 0)!.scale!;
    expect(reversed[0]).toMatchObject({ value: 1.5, ease: 'easeOut' });
    expect(reversed[1].value).toBe(1);
  });

  it('removes the end key, or the whole animation when only one change is left', () => {
    expect(removeSegment(zoom(), 'scale', 0).keys?.scale?.map((k) => k.at)).toEqual([0, 2]);
    const single: Keyframes = {
      scale: [
        { at: 0, value: 1 },
        { at: 1, value: 2 },
      ],
    };
    expect(removeSegment(single, 'scale', 0)).toEqual({ keys: undefined, staticValue: 1 });
  });

  it('edits values and timing without passing neighbouring keys', () => {
    const moved = editSegment(zoom(), 'scale', 1, { start: 0, length: 5, to: 2 }, 0.04)!.scale!;
    expect(moved[1].at).toBeCloseTo(0.04);
    expect(moved[2]).toMatchObject({ value: 2 });
    expect(moved[2].at).toBeCloseTo(5.04);
  });
});
