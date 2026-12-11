import test from 'node:test';
import assert from 'node:assert/strict';
import { stickerCategories, stickerRecord } from './sticker-library.mjs';

test('sticker records keep public metadata and a contained relative file', () => {
  const record = stickerRecord(
    {
      titles: { en: 'Happy Holi Element 05' },
      categories: [{ id: 669862, name: 'Bollywood' }, { id: 669862 }],
      secret_key: 'never copied',
    },
    '7_Happy_Holi_Element_05',
    'Happy Holi Element 05.webm',
  );
  assert.deepEqual(record, {
    id: '7_Happy_Holi_Element_05',
    name: 'Happy Holi Element 05',
    categories: ['669862'],
    file: '7_Happy_Holi_Element_05/Happy Holi Element 05.webm',
    kind: 'video',
  });
});

test('placeholder titles fall back to the original file name', () => {
  const record = stickerRecord({ titles: { en: '???' } }, '7_Callout_10', 'Callout 10.png');
  assert.equal(record.name, 'Callout 10');
  assert.equal(record.kind, 'image');
});

test('categories follow the Stickers tree order and collect uncategorized stickers', () => {
  const tree = {
    en: [
      {
        id: 23,
        title: 'Elements',
        children: [
          {
            id: 113684,
            title: 'Stickers',
            children: [
              { id: 2, title: 'Arrow', list_order: 7 },
              {
                id: 1,
                title: 'Trending',
                list_order: 0,
                children: [{ id: 3, title: 'Hot', list_order: 0 }],
              },
            ],
          },
        ],
      },
    ],
  };
  const stickers = [{ categories: ['3'] }, { categories: ['999'] }];
  const categories = stickerCategories(tree, stickers);
  assert.deepEqual(
    categories.map((category) => category.name),
    ['Trending', 'Arrow', 'Other stickers'],
  );
  assert.deepEqual(categories[0].children, [{ id: '3', name: 'Hot', children: [] }]);
  assert.deepEqual(stickers[1].categories, ['999', 'other']);
  assert.deepEqual(stickers[0].categories, ['3']);
});
