import { expect, it } from 'vitest';
import { filterPresets } from './features/library/presets';
import { compareFilters } from './features/library/filterOrder';

it('keeps the reset first and sorts filter names naturally across categories', () => {
  expect(filterPresets[0].name).toBe('Original');
  expect(filterPresets).toEqual([...filterPresets].sort(compareFilters));
  const filters = ['Zoom 10', 'blur', 'Original', 'zoom 2'].map((name) => ({ name }));
  expect(filters.sort(compareFilters).map((entry) => entry.name)).toEqual([
    'Original',
    'blur',
    'zoom 2',
    'Zoom 10',
  ]);
});
