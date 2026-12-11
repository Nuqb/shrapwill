import { describe, expect, it, vi } from 'vitest';
import { pictureAt } from './features/preview/animation';
import { defaults, type Clip, type Properties } from './types';
import { propertiesAt, removeKey, upsertKey, valueAt } from './features/preview/keyframes';
import { keyframedForm } from './features/inspector/keyframes';

const keys = [
  { at: 1, value: 0 },
  { at: 2, value: 10, ease: 'ease' as const },
  { at: 3, value: 20, ease: 'hold' as const },
  { at: 4, value: 0 },
];

describe('keyframes', () => {
  it('samples effect strength inside the attached range and leaves clip opacity alone', () => {
    const clip = {
      start: 30,
      props: {
        ...defaults,
        opacity: 0.7,
        effectStrength: 0,
        effectRange: [5, 15],
        keyframes: {
          effectStrength: [
            { at: 0, value: 0 },
            { at: 1, value: 1 },
          ],
        },
      },
    } as Clip;
    expect([34, 35, 40, 44, 45].map((f) => pictureAt(clip, f, 20).effectStrength)).toEqual([
      0,
      expect.closeTo(0.25, 5),
      0.5,
      expect.closeTo(0.7, 5),
      0,
    ]);
    expect(pictureAt(clip, 45, 20).opacity).toBe(0.7);
  });
  it('evaluate like the core: linear, eased, held, and clamped', () => {
    expect(valueAt(keys, 0)).toBe(0);
    expect(valueAt(keys, 1.5)).toBe(5);
    expect(valueAt(keys, 2.25)).toBeCloseTo(11.5625);
    expect(valueAt(keys, 3.9)).toBe(20);
    expect(valueAt(keys, 9)).toBe(0);
    expect(valueAt([], 1)).toBeUndefined();
  });
  it('substitute keyed values only for keyed properties', () => {
    const props = { ...defaults, x: 50, keyframes: { opacity: [{ at: 0, value: 0.25 }] } };
    const at = propertiesAt(props, 1);
    expect(at.opacity).toBe(0.25);
    expect(at.x).toBe(50);
  });
  it('upsert near-equal times and drop empty sets', () => {
    let set = upsertKey(undefined, 'x', 1, 5, 0.01);
    set = upsertKey(set, 'x', 1.005, 7, 0.01);
    set = upsertKey(set, 'x', 0.5, 1, 0.01);
    expect(set.x).toEqual([
      { at: 0.5, value: 1 },
      { at: 1.005, value: 7 },
    ]);
    expect(removeKey(removeKey(set, 'x', 0.5, 0.01), 'x', 1, 0.01)).toBeUndefined();
  });
  it('edits of keyed properties become keys at the playhead', () => {
    const value: Properties = {
      ...defaults,
      scale: 1,
      keyframes: { scale: [{ at: 0, value: 0.5 }] },
    };
    const onCommit = vi.fn();
    const form = keyframedForm(
      { value, disabled: false, onChange: vi.fn(), onCommit },
      { at: 2, tolerance: 0.01, seek: vi.fn() },
    );
    expect(form.value.scale).toBe(0.5);
    form.onCommit({ ...form.value, scale: 2, rotation: 15 });
    const committed = onCommit.mock.calls[0][0] as Properties;
    expect(committed.scale).toBe(1);
    expect(committed.rotation).toBe(15);
    expect(committed.keyframes?.scale).toEqual([
      { at: 0, value: 0.5 },
      { at: 2, value: 2 },
    ]);
  });
});
