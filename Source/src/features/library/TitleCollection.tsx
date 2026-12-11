import { FavoriteCard, useFavoriteFilter, FavoritesOnly } from './Favorites';
import { compareNames } from '../../displayOrder';
import { useContext, useMemo, useState } from 'react';
import { useEditor } from '../../app/EditorContext';
import { titlePresets, matchesPreset } from './presets';
import { TitleCategoryNavigation } from './CategoryNavigation';
import { TitlePresetCard } from './TitlePresets';
import { PackTitleCard } from './PackTitleCard';
import { usePackTitles } from './usePackTitles';
import type { PackTitle } from './packTitles';
import { AutoCaptionPanel } from '../captions/AutoCaptionPanel';
import { CustomTitles } from '../captions/CustomTitles';
import {
  categoryContains,
  titleCategoryId,
  titleCategoryNames,
  type TitleCategory,
} from './titleCategories';

/** Cards rendered before "Show more"; large libraries stay responsive. */
const PAGE = 120;

type TitleItem =
  | {
      kind: 'builtin';
      key: string;
      name: string;
      category: string;
      preset: (typeof titlePresets)[number];
    }
  | { kind: 'pack'; key: string; name: string; category: string; title: PackTitle };

function titleItems(pack: PackTitle[]): TitleItem[] {
  const builtin = titlePresets.map((preset) => ({
    kind: 'builtin' as const,
    key: preset.style,
    name: preset.name,
    category: titleCategoryId(preset),
    preset,
  }));
  const external = pack.map((title) => ({
    kind: 'pack' as const,
    key: `pack:${title.id}`,
    name: title.name,
    category: title.category?.id ?? '',
    title,
  }));
  return [...builtin, ...external].sort(compareNames);
}

function TitleCard({ item }: { item: TitleItem }) {
  return item.kind === 'builtin' ? (
    <TitlePresetCard t={item.preset} />
  ) : (
    <PackTitleCard title={item.title} />
  );
}

function TitleResults({
  visible,
  total,
  search,
}: {
  visible: TitleItem[];
  total: number;
  search: string;
}) {
  const [shown, setShown] = useState(PAGE);
  return (
    <>
      <p className="preset-count" aria-live="polite">
        {visible.length} of {total} presets
      </p>
      {visible.length ? (
        <div className="preset-grid">
          {visible.slice(0, shown).map((item) => (
            <FavoriteCard key={item.key} scope="Titles" id={item.key} name={item.name}>
              <TitleCard item={item} />
            </FavoriteCard>
          ))}
        </div>
      ) : (
        <p className="preset-empty">
          {search.trim()
            ? 'No titles match this search in this category.'
            : 'No titles are available in this category yet.'}
        </p>
      )}
      {visible.length > shown ? (
        <button className="preset-more" onClick={() => setShown(shown + PAGE)}>
          Show more ({visible.length - shown} remaining)
        </button>
      ) : null}
    </>
  );
}

export function TitleCollection() {
  const { search, titleSection: section, setTitleSection: setSection } = useEditor();
  const only = useContext(FavoritesOnly);
  const matchesFavorite = useFavoriteFilter('Titles');
  const pack = usePackTitles();
  const [category, setCategory] = useState<TitleCategory | null>(null);
  const items = useMemo(() => titleItems(pack), [pack]);
  const visible = items.filter((item) => {
    const matchesCategory = !category || categoryContains(category, item.category);
    const path = titleCategoryNames(item.category).join(' ');
    return (
      matchesFavorite(item.key) &&
      matchesCategory &&
      matchesPreset({ name: item.name, category: path }, search)
    );
  });
  return (
    <div className="preset-collection sidebar-categories title-collection">
      <TitleCategoryNavigation
        selected={section === 'built-in' ? category?.id || 'all' : ''}
        onSelect={(value) => {
          setCategory(value);
          setSection('built-in');
        }}
        extra={
          <>
            <button aria-pressed={section === 'custom'} onClick={() => setSection('custom')}>
              Custom Titles
            </button>
            <button aria-pressed={section === 'voices'} onClick={() => setSection('voices')}>
              Voice Profiles
            </button>
            <button aria-pressed={section === 'captions'} onClick={() => setSection('captions')}>
              Auto Captions
            </button>
          </>
        }
      />
      {/* A new category or search starts again from the first page. */}
      {section === 'built-in' && (
        <div className="preset-results">
          <TitleResults
            key={`${category?.id ?? 'all'}:${search}`}
            visible={visible}
            total={items.length}
            search={search}
          />
          {only && !category && <CustomTitles search={search} />}
        </div>
      )}
      {section === 'custom' && <CustomTitles search={search} />}
      {section === 'voices' && <CustomTitles search={search} kind="voice" />}
      {section === 'captions' && <AutoCaptionPanel />}
    </div>
  );
}
