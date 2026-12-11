import { expect, it } from 'vitest';
import { defaults, type Properties, type Keyframe } from '../../types';
import { curvePresets, progress } from './easing';
import { letterboxHeight } from './letterbox';

it('uses the Keyframes gallery curves in the direction of travel', () => {
  const curves: Pick<Keyframe, 'ease' | 'curve'>[] = [
    ...curvePresets.map(({ id }) => ({ ease: id })),
    { ease: 'custom', curve: [0.2, 0.7, 0.6, 0.9] },
  ];
  for (const curve of curves) {
    const props: Properties = {
      ...defaults,
      effectKnobs: [20, 1, 1, 1, 1],
      letterboxCurves: { in: curve, out: curve },
    };
    expect(letterboxHeight(props, 10, 121, 30)).toBeCloseTo(20 * progress(curve, 1 / 3));
    expect(letterboxHeight(props, 100, 121, 30)).toBeCloseTo(20 * (1 - progress(curve, 1 / 3)));
    expect(letterboxHeight(props, 120, 121, 30)).toBe(0);
  }
});

it('fits both slides on short ranges and keeps legacy three-knob clips at full height after entry', () => {
  const both = { ...defaults, effectKnobs: [20, 1, 1, 1, 1] };
  expect([0, 1, 2].map((frame) => letterboxHeight(both, frame, 3, 30))).toEqual([0, 20, 0]);
  expect(letterboxHeight(both, 0, 1, 30)).toBe(0);
  expect(letterboxHeight({ ...defaults, effectKnobs: [20, 1, 1] }, 59, 60, 30)).toBe(20);
});
