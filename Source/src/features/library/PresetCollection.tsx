import { FavoriteCard, useFavoriteFilter } from './Favorites';
import { useMemo, useState, type ReactNode } from 'react';
import { useEditor } from '../../app/EditorContext';
import { matchesPreset } from './presets';
import { compareLabels } from '../../displayOrder';
import { orderedCategoryItems, type PresetCategoryGroup } from './presetOrdering';
import { isOnlineOnlyCategory } from './CategoryNavigation';

export function PresetCollection<T extends { name: string; category: string }>({
  items,
  renderItem,
  itemId,
  categoryGroups,
}: {
  items: T[];
  itemId: (item: T) => string;
  renderItem: (item: T, category: string) => ReactNode;
  categoryGroups?: PresetCategoryGroup[];
}) {
  const { search, tab } = useEditor();
  const matchesFavorite = useFavoriteFilter(tab);
  const [category, setCategory] = useState('All');
  const categories = [...new Set(items.map((item) => item.category))];
  const displayedCategories = [...new Set(categoryGroups?.map((group) => group.name) ?? categories)]
    .filter((name) => name !== 'All' && !isOnlineOnlyCategory(name))
    .sort(compareLabels);
  const orderedItems = useMemo(
    () => (categoryGroups ? orderedCategoryItems(items, categoryGroups, category) : items),
    [items, categoryGroups, category],
  );
  const visible = useMemo(
    () =>
      orderedItems.filter(
        (item) =>
          matchesFavorite(itemId(item)) &&
          matchesPreset(item, search) &&
          (categoryGroups || category === 'All' || item.category === category),
      ),
    [orderedItems, matchesFavorite, itemId, search, categoryGroups, category],
  );
  // The grid is rebuilt only when its items change, not on every editor render
  // (playback re-renders the editor many times a second). `itemId` and `renderItem`
  // must therefore be stable.
  const grid = useMemo(
    () =>
      visible.map((item) => (
        <FavoriteCard scope={tab} key={itemId(item)} id={itemId(item)} name={item.name}>
          {renderItem(item, category)}
        </FavoriteCard>
      )),
    [visible, tab, itemId, renderItem, category],
  );
  return (
    <div className="preset-collection sidebar-categories">
      <nav className="preset-categories" aria-label={`${tab} categories`}>
        {['All', ...displayedCategories].map((name) => (
          <button key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>
            {name}
          </button>
        ))}
      </nav>
      <div className="preset-results">
        <p className="preset-count" aria-live="polite">
          {visible.length} of {items.length} presets
        </p>
        {visible.length ? (
          <div className="preset-grid">{grid}</div>
        ) : (
          <p className="preset-empty">
            {categoryGroups && category !== 'All' && !search
              ? 'No effects from this category have been ported yet.'
              : 'No presets match. Try another search or category.'}
          </p>
        )}
      </div>
    </div>
  );
}
