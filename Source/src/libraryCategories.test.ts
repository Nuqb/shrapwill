import { describe, expect, it } from 'vitest';
import { shownCategories } from './features/library/CategoryNavigation';

describe('library category navigation', () => {
  it('hides online-only Trending categories at any depth and keeps the rest', () => {
    const tree = [
      { id: '1', name: 'Trending', children: [] },
      {
        id: '2',
        name: 'Title Effects',
        children: [
          { id: '3', name: ' trending ', children: [] },
          { id: '4', name: 'Minimal', children: [] },
        ],
      },
    ];
    expect(shownCategories(tree)).toEqual([
      { id: '2', name: 'Title Effects', children: [{ id: '4', name: 'Minimal', children: [] }] },
    ]);
  });
});
