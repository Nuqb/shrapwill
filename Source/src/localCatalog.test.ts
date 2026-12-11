import { describe, expect, it } from 'vitest';
import { libraryPath, visibleItems as visibleStickers } from './features/library/local/catalog';
import type { Sticker, StickerCategory } from './services/desktop/stickers';

const categories: StickerCategory[] = [
  { id: '1', name: 'Trending', children: [] },
  { id: '2', name: 'SFX Sticker', children: [{ id: '3', name: 'Arrow', children: [] }] },
];
const sticker = (id: string, name: string, ids: string[]): Sticker => ({
  id,
  name,
  categories: ids,
  file: `${id}/${name}.webm`,
  kind: 'video',
});
const stickers = [
  sticker('a', 'Happy Holi 05', ['1']),
  sticker('b', 'Comic Pop 2', ['3']),
  sticker('c', 'Wedding Ring', ['1', '3']),
];

describe('local library catalog', () => {
  it('includes nested categories when a parent is selected', () => {
    const ids = visibleStickers(stickers, categories, categories[1], '').map((s) => s.id);
    expect(ids).toEqual(['b', 'c']);
  });
  it('lists every sticker once for All', () => {
    expect(visibleStickers(stickers, categories, null, '')).toHaveLength(3);
  });
  it('searches names and category names with every term', () => {
    expect(visibleStickers(stickers, categories, null, 'pop').map((s) => s.id)).toEqual(['b']);
    expect(visibleStickers(stickers, categories, null, 'arrow ring').map((s) => s.id)).toEqual([
      'c',
    ]);
  });
  it('builds Windows paths under the library root', () => {
    expect(libraryPath('F:\\App\\Stickers\\', 'a/Happy.webm')).toBe(
      'F:\\App\\Stickers\\a\\Happy.webm',
    );
  });
});
