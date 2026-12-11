// Pure helpers for the sticker library catalog, kept separate for unit tests.
import path from 'node:path';

const STICKERS_ROOT_ID = 113684;
const OTHER = { id: 'other', name: 'Other stickers', children: [] };

const readable = (name) => (/[A-Za-z0-9]/.test(name || '') ? name.trim() : '');

export function stickerRecord(resource, directory, file, rename = (name) => name) {
  const extension = path.extname(file).toLowerCase();
  const id = directory.replace(/[^A-Za-z0-9_-]/g, '_');
  const name =
    readable(resource.titles?.en) ||
    readable(path.basename(file, extension)) ||
    directory.replace(/_/g, ' ');
  return {
    id,
    name: rename(name),
    categories: [...new Set((resource.categories || []).map((category) => String(category.id)))],
    file: `${rename(id)}/${rename(file)}`,
    kind: ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(extension) ? 'image' : 'video',
  };
}

function findRoot(value) {
  if (!value || typeof value !== 'object') return undefined;
  if (value.id === STICKERS_ROOT_ID && Array.isArray(value.children)) return value;
  for (const child of Object.values(value)) {
    const found = findRoot(child);
    if (found) return found;
  }
  return undefined;
}

function category(node, rename) {
  return {
    id: String(node.id),
    name: rename(node.title ?? ''),
    children: [...(node.children || [])]
      .sort((a, b) => a.list_order - b.list_order)
      .map((child) => category(child, rename)),
  };
}

function ids(node) {
  return [node.id, ...node.children.flatMap(ids)];
}

// Follows the source Stickers tree order; uncategorized stickers keep a final category.
export function stickerCategories(tree, stickers, rename = (name) => name) {
  const root = findRoot(tree);
  const categories = root ? category(root, rename).children : [];
  const known = new Set(categories.flatMap(ids));
  const orphaned = stickers.filter((sticker) => !sticker.categories.some((id) => known.has(id)));
  for (const sticker of orphaned) sticker.categories.push(OTHER.id);
  return orphaned.length ? [...categories, OTHER] : categories;
}
