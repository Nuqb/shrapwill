import { compareNames } from '../../../displayOrder';
import type { LibraryCategory } from '../../../services/desktop/libraryTypes';

export type { LibraryCategory };
/** The fields every local library item shares. */
export type CatalogItem = { name: string; categories: string[] };

/** IDs of a category and all of its nested categories. */
export function categoryIds(category: LibraryCategory): Set<string> {
  const ids = new Set([category.id]);
  for (const child of category.children) for (const id of categoryIds(child)) ids.add(id);
  return ids;
}

function categoryNames(categories: LibraryCategory[]): Map<string, string> {
  const names = new Map<string, string>();
  const visit = (category: LibraryCategory) => {
    names.set(category.id, category.name);
    category.children.forEach(visit);
  };
  categories.forEach(visit);
  return names;
}

/** Items in a category (or all) whose name or category names match every search term. */
export function visibleItems<T extends CatalogItem>(
  items: T[],
  categories: LibraryCategory[],
  selected: LibraryCategory | null,
  search: string,
): T[] {
  const ids = selected ? categoryIds(selected) : null;
  const names = categoryNames(categories);
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  return items
    .filter((item) => {
      if (ids && !item.categories.some((id) => ids.has(id))) return false;
      if (!terms.length) return true;
      const text = [item.name, ...item.categories.map((id) => names.get(id) || '')]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => text.includes(term));
    })
    .sort(compareNames);
}

/** Joins a catalog-relative path onto the library root using Windows separators. */
export function libraryPath(root: string, relative: string) {
  return `${root.replace(/[\\/]+$/, '')}\\${relative.replace(/\//g, '\\')}`;
}
