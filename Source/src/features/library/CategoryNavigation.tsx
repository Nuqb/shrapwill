import { compareNames } from '../../displayOrder';
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { titleCategories } from './titleCategories';
import { useCollapse } from '../motion/expandCollapse';

/** A library category tree node shared by titles and stickers. */
export type LibraryCategory = { id: string; name: string; children: LibraryCategory[] };

/** Categories that only list online picks; Shrapwill's local libraries have no such feed. */
export const isOnlineOnlyCategory = (name: string) => /^trending$/i.test(name.trim());
/** The category tree without online-only categories. Items keep their other categories. */
export function shownCategories<T extends LibraryCategory>(categories: T[]): T[] {
  return categories
    .filter((category) => !isOnlineOnlyCategory(category.name))
    .sort(compareNames)
    .map((category) => ({ ...category, children: shownCategories(category.children) }));
}
type CategorySelection<T extends LibraryCategory = LibraryCategory> = {
  selected: string;
  onSelect: (category: T | null) => void;
};

function CategoryItem({
  category,
  selection,
}: {
  category: LibraryCategory;
  selection: CategorySelection;
}) {
  const [expanded, setExpanded] = useState(false);
  const subcategories = useCollapse<HTMLUListElement>(expanded);
  const hasChildren = category.children.length > 0;
  return (
    <li>
      <button
        aria-pressed={selection.selected === category.id}
        aria-expanded={hasChildren ? expanded : undefined}
        onClick={() => {
          selection.onSelect(category);
          if (hasChildren) setExpanded(!expanded);
        }}
      >
        {hasChildren && (
          <ChevronRight
            size={12}
            className={'expand-chevron' + (expanded ? ' expanded' : '')}
            aria-hidden="true"
          />
        )}
        <span>{category.name}</span>
      </button>
      {hasChildren && subcategories.shown && (
        <ul ref={subcategories.ref}>
          {category.children.map((child) => (
            <CategoryItem key={child.id} category={child} selection={selection} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function CategoryNavigation<T extends LibraryCategory>({
  label,
  categories,
  extra,
  ...selection
}: CategorySelection<T> & { label: string; categories: T[]; extra?: React.ReactNode }) {
  const select = selection as CategorySelection;
  return (
    <nav className="preset-categories title-categories" aria-label={`${label} categories`}>
      {extra}
      <button aria-pressed={selection.selected === 'all'} onClick={() => selection.onSelect(null)}>
        All
      </button>
      <ul>
        {shownCategories(categories).map((category) => (
          <CategoryItem key={category.id} category={category} selection={select} />
        ))}
      </ul>
    </nav>
  );
}

export function TitleCategoryNavigation(
  selection: CategorySelection<(typeof titleCategories)[number]> & { extra?: React.ReactNode },
) {
  return <CategoryNavigation label="Titles" categories={titleCategories} {...selection} />;
}
