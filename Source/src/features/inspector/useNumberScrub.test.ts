import { describe, expect, it } from 'vitest';
import { scrubIncrement } from './useNumberScrub';

describe('scrubIncrement', () => {
  it('changes by 1 per pixel, or 0.1 with Shift', () => {
    expect(scrubIncrement({ min: -10000, max: 10000 }, false)).toBe(1);
    expect(scrubIncrement({ min: -360, max: 360 }, true)).toBeCloseTo(0.1);
  });

  it('scales short ranges so a full sweep takes about 100 pixels', () => {
    expect(scrubIncrement({ min: -1, max: 1 }, false)).toBeCloseTo(0.02);
    expect(scrubIncrement({ min: 0, max: 1 }, true)).toBeCloseTo(0.001);
  });
});
