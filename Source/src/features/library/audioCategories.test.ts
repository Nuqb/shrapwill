import { describe, expect, it } from 'vitest';
import type { ContentLibraryEntry } from '../../services/desktop/contentLibrary';
import { audioCategories, visibleAudio } from './audioCategories';

function entry(
  name: string,
  section: ContentLibraryEntry['section'],
  categories: string[],
): ContentLibraryEntry {
  return {
    id: `${section}:${name}`,
    name,
    section,
    category: categories[0] ?? '',
    categories,
    kind: section === 'music' || section === 'sound-effects' ? 'audio' : 'video',
    duration: 1,
    file: { sha256: 'ab'.repeat(32), ext: 'mp3' },
    hasAlpha: false,
  };
}

const entries = [
  entry('Swish', 'sound-effects', ['Whoosh', 'Transition']),
  entry('Bell', 'sound-effects', ['Beep & Bell']),
  entry('Morning', 'music', ['Lofi']),
  entry('Arrow', 'elements', ['Shapes']),
];

describe('library audio categories', () => {
  it('lists each audio section with the categories its items use', () => {
    expect(audioCategories(entries)).toEqual([
      { id: 'music', name: 'Music', section: 'music', children: [expect.anything()] },
      {
        id: 'sound-effects',
        name: 'Sound effects',
        section: 'sound-effects',
        children: ['Whoosh', 'Transition', 'Beep & Bell'].map((name) => ({
          id: `sound-effects:${name}`,
          name,
          section: 'sound-effects',
          category: name,
          children: [],
        })),
      },
    ]);
    expect(audioCategories([entries[3]])).toEqual([]);
  });

  it('shows an item in every category it belongs to and searches names and categories', () => {
    const [, effects] = audioCategories(entries);
    const names = (selected: (typeof effects)['children'][number] | null, search = '') =>
      visibleAudio(entries, selected, search).map((e) => e.name);
    expect(names(null)).toEqual(['Morning', 'Bell', 'Swish']);
    expect(names(effects)).toEqual(['Bell', 'Swish']);
    expect(names(effects.children[0])).toEqual(['Swish']);
    expect(names(effects.children[1])).toEqual(['Swish']);
    expect(names(null, 'transition')).toEqual(['Swish']);
    expect(names(effects.children[2], 'swish')).toEqual([]);
  });
});
