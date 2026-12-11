import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampPlaybackSpeed,
  nextPlaybackSpeed,
  playbackSpeedStorageKey,
  readPlaybackSpeed,
} from './playbackSpeed';
import { playbackPosition } from '../features/preview/playbackClock';

afterEach(() => vi.unstubAllGlobals());

describe('player speed', () => {
  it('steps 1× → 2× → 4× → 1×, and from an in-between speed to the next step', () => {
    expect(nextPlaybackSpeed(1)).toBe(2);
    expect(nextPlaybackSpeed(2)).toBe(4);
    expect(nextPlaybackSpeed(4)).toBe(1);
    expect(nextPlaybackSpeed(1.5)).toBe(2);
    expect(nextPlaybackSpeed(0.5)).toBe(1);
  });

  it('keeps typed speeds between 0.1× and 4× at tenths', () => {
    expect(clampPlaybackSpeed(2.46)).toBe(2.5);
    expect(clampPlaybackSpeed(9)).toBe(4);
    expect(clampPlaybackSpeed(0)).toBe(0.1);
    expect(clampPlaybackSpeed(Number.NaN)).toBe(1);
  });

  it('remembers the speed, falling back to 1× for missing or bad values', () => {
    const store = new Map([[playbackSpeedStorageKey, '2.5']]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null });
    expect(readPlaybackSpeed()).toBe(2.5);
    store.set(playbackSpeedStorageKey, 'fast');
    expect(readPlaybackSpeed()).toBe(1);
    store.clear();
    expect(readPlaybackSpeed()).toBe(1);
  });

  it('advances the playhead faster at a higher speed', () => {
    const state = { frame: 0, playing: true, plan: { duration: 10_000 } as never };
    const fps = { num: 30, den: 1 };
    const at = (rate: number) =>
      playbackPosition({ state, clock: { frame: 100, time: 0, rate }, now: 1000, fps }).frame;
    expect(at(1)).toBe(130);
    expect(at(2)).toBe(160);
    expect(at(0.5)).toBe(115);
  });
});
