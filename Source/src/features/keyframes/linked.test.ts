import { describe, expect, it } from 'vitest';
import type { Keyframes } from '../../types';
import {
  addReverse,
  clipCurve,
  linkedKeys,
  linkedSegments,
  reversedCurve,
  reversePlacement,
  setClipCurve,
} from './linked';

// A Transform ◆ zoom: scale and position change together from 0s to 1s; rotation moves later.
const zoom = (): Keyframes => ({
  scale: [
    { at: 0, value: 1, ease: 'easeIn' },
    { at: 1, value: 2 },
  ],
  x: [
    { at: 0, value: 0, ease: 'easeIn' },
    { at: 1, value: 100 },
  ],
  rotation: [
    { at: 0.5, value: 0 },
    { at: 1, value: 90 },
  ],
});

describe('linked keyframe changes', () => {
  it('links changes over the same span, the pressed one first', () => {
    expect(linkedSegments(zoom(), 'x', 0)).toEqual([
      { property: 'x', index: 0 },
      { property: 'scale', index: 0 },
    ]);
    expect(linkedSegments(zoom(), 'x', 1)).toEqual([]);
    expect(linkedKeys(zoom(), 'scale', 1)).toEqual([
      { property: 'scale', index: 1 },
      { property: 'x', index: 1 },
      { property: 'rotation', index: 1 },
    ]);
  });

  it('gives every change on the clip one curve and reports it', () => {
    expect(clipCurve(zoom())).toBe('mixed');
    const glide = setClipCurve(zoom(), 'glide');
    expect(clipCurve(glide)).toBe('glide');
    expect(glide.scale).toEqual([
      { at: 0, value: 1, ease: 'glide' },
      { at: 1, value: 2 },
    ]);
    expect(clipCurve(setClipCurve(zoom(), ''))).toBe('');
    expect(clipCurve({})).toBeNull();
  });

  it('plays curves backwards', () => {
    expect(reversedCurve({ at: 0, value: 0, ease: 'easeIn' })).toEqual({ ease: 'easeOut' });
    expect(reversedCurve({ at: 0, value: 0, ease: 'glide' })).toEqual({ ease: 'glide' });
    expect(reversedCurve({ at: 0, value: 0, ease: 'bounceOut' })).toEqual({ ease: 'bounceIn' });
    expect(reversedCurve({ at: 0, value: 0 })).toEqual({});
  });

  it('places a reverse only after the change ends, inside the clip and with room', () => {
    const refs = linkedSegments(zoom(), 'scale', 0);
    expect(reversePlacement(zoom(), refs, 0.4, 5)).toEqual({ start: 1, end: 2, ok: true });
    expect(reversePlacement(zoom(), refs, 3, 5)).toEqual({ start: 3, end: 4, ok: true });
    expect(reversePlacement(zoom(), refs, 4.5, 5).ok).toBe(false);
    const later = { ...zoom(), scale: [...zoom().scale!, { at: 2.5, value: 3 }] };
    expect(reversePlacement(later, refs, 2, 5).ok).toBe(false);
  });

  it('adds the reverse of every linked change where it was placed', () => {
    const keys = zoom();
    const next = addReverse(keys, linkedSegments(keys, 'scale', 0), 3);
    expect(next.scale).toEqual([
      { at: 0, value: 1, ease: 'easeIn' },
      { at: 1, value: 2 },
      { at: 3, value: 2, ease: 'easeOut' },
      { at: 4, value: 1 },
    ]);
    expect(next.x?.map((key) => [key.at, key.value])).toEqual([
      [0, 0],
      [1, 100],
      [3, 100],
      [4, 0],
    ]);
    expect(next.rotation).toEqual(keys.rotation);
  });
});
