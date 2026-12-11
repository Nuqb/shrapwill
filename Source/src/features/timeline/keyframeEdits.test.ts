import { describe, expect, it } from 'vitest';
import type { Clip, Keyframes } from '../../types';
import {
  keyframeEase,
  keyframeFocusAt,
  keyframeFrames,
  moveKeyframes,
  removeKeyframes,
  replaceRow,
  rowKeys,
  rowOf,
  setKeyframeEase,
} from './keyframeEdits';

const fps = 30;
const keys: Keyframes = {
  x: [
    { at: 0, value: 0 },
    { at: 1, value: 10, ease: 'ease' },
  ],
  opacity: [
    { at: 1, value: 0.5, ease: 'ease' },
    { at: 2, value: 1 },
  ],
};

describe('timeline keyframe edits', () => {
  it('lists merged frames inside the clip', () => {
    const clip = { duration: 45, props: { keyframes: keys } } as unknown as Clip;
    expect(keyframeFrames(clip, fps)).toEqual([0, 30]);
  });

  it('moves every property key at a frame and keeps lists sorted', () => {
    const moved = moveKeyframes(keys, 30, 75, fps)!;
    expect(moved.x!.map((k) => k.at)).toEqual([0, 2.5]);
    expect(moved.opacity!.map((k) => k.at)).toEqual([2, 2.5]);
    expect(moved.x![1]).toMatchObject({ value: 10, ease: 'ease' });
  });

  it('replaces keys already at the drop frame', () => {
    const moved = moveKeyframes(keys, 0, 30, fps)!;
    expect(moved.x).toEqual([{ at: 1, value: 0 }]);
    expect(moved.opacity).toEqual(keys.opacity);
  });

  it('removes a frame and drops the set when empty', () => {
    expect(removeKeyframes(keys, 30, fps)).toEqual({
      x: [{ at: 0, value: 0 }],
      opacity: [{ at: 2, value: 1 }],
    });
    expect(removeKeyframes({ x: [{ at: 0, value: 1 }] }, 0, fps)).toBeUndefined();
  });

  it('reads and writes interpolation at a frame', () => {
    expect(keyframeEase(keys, 30, fps)).toBe('ease');
    const held = setKeyframeEase(keys, 30, fps, 'hold')!;
    expect(keyframeEase(held, 30, fps)).toBe('hold');
    const linear = setKeyframeEase(held, 30, fps, '')!;
    expect(linear.x![1]).toEqual({ at: 1, value: 10 });
    expect(keyframeEase(keys, 0, fps)).toBe('');
  });
  it('opens the panel on the change starting at a key, else the key itself', () => {
    // At 1s, x ends but opacity starts a change, so opacity's segment is chosen.
    expect(keyframeFocusAt(keys, 30, fps)).toEqual({ property: 'opacity', index: 0 });
    expect(keyframeFocusAt(keys, 0, fps)).toEqual({ property: 'x', index: 0 });
    // The last key of every property still opens, on that key.
    expect(keyframeFocusAt(keys, 60, fps)).toEqual({ property: 'opacity', index: 1 });
    expect(keyframeFocusAt(keys, 15, fps)).toBeUndefined();
  });
});

describe('picture and audio keyframe rows', () => {
  const mixed: Keyframes = {
    x: [{ at: 0, value: 0 }],
    gainDb: [
      { at: 0, value: 0 },
      { at: 2, value: -6 },
    ],
  };
  const clip = { duration: 90, props: { keyframes: mixed } } as unknown as Clip;

  it('draws volume keys only in the audio row', () => {
    expect(rowOf('gainDb')).toBe('audio');
    expect(rowOf('opacity')).toBe('picture');
    expect(keyframeFrames(clip, fps, 'picture')).toEqual([0]);
    expect(keyframeFrames(clip, fps, 'audio')).toEqual([0, 60]);
    expect(keyframeFrames(clip, fps)).toEqual([0, 60]);
  });

  it('edits one row without touching the other', () => {
    const audio = rowKeys(mixed, 'audio');
    const moved = replaceRow(mixed, 'audio', moveKeyframes(audio, 0, 30, fps));
    expect(moved).toEqual({
      x: [{ at: 0, value: 0 }],
      gainDb: [
        { at: 1, value: 0 },
        { at: 2, value: -6 },
      ],
    });
    const cleared = replaceRow(
      mixed,
      'picture',
      removeKeyframes(rowKeys(mixed, 'picture'), 0, fps),
    );
    expect(cleared).toEqual({ gainDb: mixed.gainDb });
    expect(replaceRow({ x: mixed.x }, 'picture', undefined)).toBeUndefined();
  });
});
