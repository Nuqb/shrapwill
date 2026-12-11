import { describe, expect, it } from 'vitest';
import type { MaskKey } from '../../types';
import { maskAt } from './clipMask';

// The same cases as `model/clip_mask.rs`, so preview and export evaluate alike.
const key = (at: number, opacity: number, x: number): MaskKey => ({
  at,
  opacity,
  paths: [
    [
      [x, 0],
      [x + 0.5, 0],
      [x + 0.5, 1],
    ],
  ],
});

describe('clip masks', () => {
  it('interpolates matching keys and holds outside them', () => {
    const mask = { keys: [key(1, 0, 0), key(2, 1, 0.4)] };
    expect(maskAt(mask, 0).paths[0][0]).toEqual([0, 0]);
    const middle = maskAt(mask, 1.5);
    expect(middle.opacity).toBeCloseTo(0.5);
    expect(middle.paths[0][0][0]).toBeCloseTo(0.2);
    expect(maskAt(mask, 9).paths[0][0]).toEqual([0.4, 0]);
  });
  it('holds the earlier key when the structure changes', () => {
    const changed = key(2, 1, 0.4);
    changed.paths[0].push([0, 1]);
    const mask = { keys: [key(1, 1, 0), changed] };
    expect(maskAt(mask, 1.9).paths[0]).toHaveLength(3);
    expect(maskAt(mask, 2).paths[0]).toHaveLength(4);
  });
  it('treats an empty mask as hiding the clip', () => {
    expect(maskAt({ keys: [] }, 0)).toEqual({ opacity: 0, paths: [] });
  });
});
