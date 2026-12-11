import { describe, expect, it } from 'vitest';
import { activeRig, emptyRig, type PuppetPin } from './rig';
import { linkDetected, offsetAt, removePin, withKey } from './pose';

const anchor = (label: string): PuppetPin => ({ label, x: 0.5, y: 0.5, radius: 0.4, travel: 1 });
describe('independent pin tracks', () => {
  it('interpolates from rest, replaces a key at the same time, and holds the final pose', () => {
    const initial = withKey(anchor('Head'), { time: 1, dx: 0.1, dy: 0.04 });
    const moved = withKey(initial, { time: 1, dx: 0.16, dy: 0.08 });
    expect(moved.keys).toHaveLength(1);
    expect(offsetAt(moved, 0.5, emptyRig, 1)).toEqual({ dx: 0.08, dy: 0.04 });
    expect(offsetAt(moved, 4, emptyRig, 1)).toEqual({ dx: 0.16, dy: 0.08 });
    const held = { ...moved, cycle: 'hold' as const };
    expect(offsetAt(held, 0.5, emptyRig, 1)).toEqual({ dx: 0, dy: 0 });
    expect(activeRig({ ...emptyRig, pins: [held] })).toBe(false);
    expect(held.keys).toEqual(moved.keys);
  });
  it('reconnects a keyed head to the hips when the chest anchor is removed', () => {
    const pins = linkDetected(['Head', 'Chest', 'Hips'].map(anchor));
    pins[0] = withKey(pins[0], { time: 1, dx: -0.05, dy: 0 });
    expect(pins.map((p) => p.parent)).toEqual([1, 2, undefined]);
    const kept = removePin(pins, 1);
    expect(kept.map((p) => p.parent)).toEqual([1, undefined]);
    expect(kept[0].keys).toEqual(pins[0].keys);
  });
});
