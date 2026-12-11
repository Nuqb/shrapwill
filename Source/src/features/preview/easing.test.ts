import { describe, expect, it } from 'vitest';
import { curveFields, curvePresets, mirroredHandles, progress } from './easing';

describe('keyframe curves', () => {
  it('start at zero and end at one for every preset but hold', () => {
    for (const preset of curvePresets.filter((p) => p.id !== 'hold')) {
      expect(progress({ ease: preset.id }, 0)).toBeCloseTo(0, 4);
      expect(progress({ ease: preset.id }, 1)).toBeCloseTo(1, 4);
    }
    expect(progress({ ease: 'hold' }, 0.99)).toBe(0);
  });

  it('match the core table', () => {
    // The same numbers are asserted in crates/core/src/model/keyframes/easing.rs.
    expect(progress({ ease: 'ease' }, 0.25)).toBeCloseTo(0.15625, 4);
    expect(progress({ ease: 'easeIn' }, 0.5)).toBeCloseTo(0.3154, 4);
    expect(progress({ ease: 'backOut' }, 0.5)).toBeCloseTo(1.0874, 4);
    expect(progress({ ease: 'bounceOut' }, 0.5)).toBeCloseTo(0.765625, 4);
    expect(progress({ ease: 'elasticOut' }, 0.3)).toBeCloseTo(0.875, 4);
    expect(progress({ ease: 'custom', curve: [0.25, 0.1, 0.25, 1] }, 0.5)).toBeCloseTo(0.8024, 4);
  });

  it('name drawn handles after a matching preset and mirror timing', () => {
    expect(curveFields([0.42, 0, 1, 1])).toEqual({ ease: 'easeIn' });
    expect(curveFields([0.2, 1.4, 0.5, 1])).toEqual({ ease: 'custom', curve: [0.2, 1.4, 0.5, 1] });
    expect(curveFields(mirroredHandles([0.42, 0, 1, 1]))).toEqual({ ease: 'easeOut' });
  });
});
