import { useFavoriteFilter } from './Favorites';
import { useMemo, useState } from 'react';
import { useEditor } from '../../app/EditorContext';
import type { ContentLibraryEntry } from '../../services/desktop/contentLibrary';
import { BundledCard, sectionTitles } from './BundledLibrary';
import { CategoryNavigation } from './CategoryNavigation';
import { MediaGrid, LibraryEmpty } from './MediaCards';
import { audioCategories, isAudioEntry, visibleAudio, type AudioCategory } from './audioCategories';
import { useIncrementalCount } from './local/useLocalLibrary';
import { useContentLibrary } from './useContentLibrary';

type AudioSelection = AudioCategory | 'imported' | null;

/** Library music and sound effects; empty when the content pack is not installed. */
export function useLibraryAudio() {
  const { entries } = useContentLibrary();
  return useMemo(() => entries.filter(isAudioEntry), [entries]);
}

function ProjectAudio() {
  const { assets } = useEditor();
  return assets.length ? <MediaGrid /> : <LibraryEmpty />;
}

/** One grid per section, revealed incrementally while scrolling. */
function LibraryAudioResults({
  items,
  resetKey,
}: {
  items: ContentLibraryEntry[];
  resetKey: string;
}) {
  const { count, sentinel } = useIncrementalCount(items.length, resetKey);
  const shown = items.slice(0, count);
  const sections = [...new Set(shown.map((entry) => entry.section))];
  return (
    <div className="bundled-library">
      {sections.map((section) => {
        const total = items.filter((entry) => entry.section === section).length;
        return (
          <section key={section} aria-label={sectionTitles[section]}>
            <h3 className="bundled-section-title">
              {sectionTitles[section]} <span>{total}</span>
            </h3>
            <div className="media-grid">
              {shown
                .filter((entry) => entry.section === section)
                .map((entry) => (
                  <BundledCard key={entry.id} entry={entry} />
                ))}
            </div>
          </section>
        );
      })}
      {count < items.length && <div ref={sentinel} className="sticker-more" />}
    </div>
  );
}

function SelectionResults({
  library,
  selected,
}: {
  library: ContentLibraryEntry[];
  selected: AudioSelection;
}) {
  const { search } = useEditor();
  const matchesFavorite = useFavoriteFilter('content');
  const category = selected === 'imported' ? null : selected;
  const items = useMemo(
    () =>
      selected === 'imported'
        ? []
        : visibleAudio(library, category, search).filter((entry) => matchesFavorite(entry.id)),
    [library, selected, category, search, matchesFavorite],
  );
  const showProject = selected === null || selected === 'imported';
  return (
    <div className="preset-results audio-results">
      {showProject && <ProjectAudio />}
      {items.length > 0 && (
        <LibraryAudioResults items={items} resetKey={`${category?.id ?? 'all'}:${search}`} />
      )}
      {!showProject && !items.length && (
        <p className="preset-empty">
          {search.trim()
            ? 'No audio matches this search in this category.'
            : 'No audio is available in this category.'}
        </p>
      )}
    </div>
  );
}

/** The Audio tab: imported project audio plus library music and sound effects by category. */
export function AudioCollection() {
  const library = useLibraryAudio();
  const categories = useMemo(() => audioCategories(library), [library]);
  const [selected, setSelected] = useState<AudioSelection>(null);
  if (!library.length) return <ProjectAudio />;
  const selectedId = selected === null ? 'all' : selected === 'imported' ? 'imported' : selected.id;
  return (
    <div className="preset-collection sidebar-categories audio-collection">
      <CategoryNavigation
        label="Audio"
        categories={categories}
        selected={selectedId}
        onSelect={setSelected}
        extra={
          <button aria-pressed={selected === 'imported'} onClick={() => setSelected('imported')}>
            Your audio
          </button>
        }
      />
      <SelectionResults library={library} selected={selected} />
    </div>
  );
}
