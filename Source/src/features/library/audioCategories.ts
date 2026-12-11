import { compareNames } from '../../displayOrder';
import type { ContentLibraryEntry } from '../../services/desktop/contentLibrary';
import type { LibraryCategory } from './CategoryNavigation';

export type AudioSection = Extract<ContentLibraryEntry['section'], 'music' | 'sound-effects'>;
/** A library section, or one category inside it when `category` is set. */
export type AudioCategory = LibraryCategory & {
  section: AudioSection;
  category?: string;
  children: AudioCategory[];
};

const audioSections: { section: AudioSection; name: string }[] = [
  { section: 'music', name: 'Music' },
  { section: 'sound-effects', name: 'Sound effects' },
];

export function isAudioEntry(
  entry: ContentLibraryEntry,
): entry is ContentLibraryEntry & { section: AudioSection } {
  return entry.section === 'music' || entry.section === 'sound-effects';
}

/** Music and sound effects, each with the categories its items are listed under. */
export function audioCategories(entries: ContentLibraryEntry[]): AudioCategory[] {
  return audioSections.flatMap(({ section, name }) => {
    const items = entries.filter((entry) => entry.section === section);
    if (!items.length) return [];
    const names = [...new Set(items.flatMap((entry) => entry.categories))];
    const children = names.map((category) => ({
      id: `${section}:${category}`,
      name: category,
      section,
      category,
      children: [],
    }));
    return [{ id: section, name, section, children }];
  });
}

/**
 * Library audio in the selected section or category (all audio when none is selected),
 * matching the search by name or category, music first and then by name.
 */
export function visibleAudio(
  entries: ContentLibraryEntry[],
  selected: AudioCategory | null,
  search: string,
) {
  const query = search.trim().toLowerCase();
  const order = audioSections.map((s) => s.section);
  return entries
    .filter(isAudioEntry)
    .filter((entry) => !selected || entry.section === selected.section)
    .filter((entry) => !selected?.category || entry.categories.includes(selected.category))
    .filter(
      (entry) =>
        !query || `${entry.name} ${entry.categories.join(' ')}`.toLowerCase().includes(query),
    )
    .sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section) || compareNames(a, b));
}
