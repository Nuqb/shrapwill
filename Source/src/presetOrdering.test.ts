import { describe, expect, it } from 'vitest';
import { orderedCategoryItems } from './features/library/presetOrdering';
import { videoEffects, videoEffectCategories } from './features/library/videoEffects';

describe('Video-effect catalog and display order', () => {
  it('retains the imported category order including empty categories', () => {
    expect(videoEffectCategories.slice(0, 6).map((group) => group.name)).toEqual([
      'Trending',
      'Annual Highlights',
      'Basic',
      'Zoom',
      'Shake',
      'Multi-Frame',
    ]);
    expect(videoEffectCategories.find((group) => group.name === 'AI Infographic')).toBeDefined();
  });
  it('orders numbered names within a category and across All', () => {
    const items = ['Zoom 10', 'alpha', 'zoom 2'].map((name) => ({ name }));
    const groups = [
      { name: 'Zoom', names: ['Zoom 10', 'zoom 2'] },
      { name: 'Other', names: ['alpha'] },
    ];
    expect(orderedCategoryItems(items, groups).map((item) => item.name)).toEqual([
      'alpha',
      'zoom 2',
      'Zoom 10',
    ]);
    expect(orderedCategoryItems(items, groups, 'Zoom')).toEqual([items[2], items[0]]);
  });
  it('shows each effect once in All', () => {
    const shake = orderedCategoryItems(videoEffects, videoEffectCategories, 'Shake');
    expect(shake.every((entry) => videoEffects.includes(entry))).toBe(true);
    const all = orderedCategoryItems(videoEffects, videoEffectCategories);
    expect(new Set(all.map((entry) => entry.name)).size).toBe(all.length);
    expect(all.length).toBe(videoEffects.length);
    expect(
      orderedCategoryItems(videoEffects, videoEffectCategories, 'Object Outline').every((entry) =>
        videoEffects.includes(entry),
      ),
    ).toBe(true);
  });
});
