import { FavoriteCard, useFavoriteFilter } from './Favorites';
import { compareNames } from '../../displayOrder';
import { memo, useEffect, useState } from 'react';
import { Plus, Music2, Film, Image as ImageIcon } from 'lucide-react';
import { useEditor } from '../../app/EditorContext';
import { useLibraryActions } from './LibraryActionsContext';
import { contentCoverUrl, type ContentBlob } from '../../services/desktop/contentPack';
import type { ContentLibraryEntry } from '../../services/desktop/contentLibrary';
import { useLibraryDrag } from '../libraryDrag/LibraryDragProvider';
import { useContentLibrary } from './useContentLibrary';

export const sectionTitles: Record<ContentLibraryEntry['section'], string> = {
  music: 'Music',
  'sound-effects': 'Sound effects',
  elements: 'Elements',
  backgrounds: 'Backgrounds',
};
const tabSections = {
  Media: ['backgrounds', 'elements'],
  Audio: ['music', 'sound-effects'],
} as const;

function useBlobUrl(blob: ContentBlob | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let current = true;
    if (blob) void contentCoverUrl(blob).then((next) => current && setUrl(next));
    return () => {
      current = false;
    };
  }, [blob?.sha256, blob?.ext]);
  return url;
}
function formatDuration(seconds: number) {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** The card picture; for library audio it is a button that plays the sound in the player. */
function BundledThumbnail({ entry }: { entry: ContentLibraryEntry }) {
  const { previewContentMedia } = useLibraryActions();
  const cover = useBlobUrl(entry.cover);
  const Icon = entry.kind === 'audio' ? Music2 : entry.kind === 'image' ? ImageIcon : Film;
  const previewable = entry.kind === 'audio' && !entry.unavailable;
  const content = (
    <>
      {cover ? <img src={cover} alt="" draggable={false} /> : <Icon size={25} />}
      {entry.duration > 0 && (
        <span className="media-duration">{formatDuration(entry.duration)}</span>
      )}
      {entry.unavailable && <span className="missing-badge">Unavailable</span>}
    </>
  );
  const className = `media-image ${entry.hasAlpha ? 'transparent-cover' : ''}`;
  return previewable ? (
    <button
      className={className}
      aria-label={`Preview ${entry.name}`}
      title={`Preview ${entry.name}`}
      onClick={() => void previewContentMedia(entry)}
    >
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
  );
}

export const BundledCard = memo(function BundledCard({ entry }: { entry: ContentLibraryEntry }) {
  const { addContentMedia } = useLibraryActions();
  const drag = useLibraryDrag();
  const unavailable = entry.unavailable;
  return (
    <FavoriteCard scope="content" id={entry.id} name={entry.name}>
      <div
        className={`media-card bundled-card ${unavailable ? 'unavailable' : ''}`}
        title={unavailable ? `${entry.name}: unavailable. ${unavailable}` : entry.name}
        onDragStart={(e) => e.preventDefault()}
        onClickCapture={drag.captureClick}
        onPointerDown={(e) => {
          if (unavailable || (e.target as Element).closest('.add-media')) return;
          drag.start(e, {
            type: 'content',
            id: entry.id,
            name: entry.name,
            kind: entry.kind === 'audio' ? 'audio' : 'video',
            duration: entry.duration,
            content: entry,
          });
        }}
      >
        <BundledThumbnail entry={entry} />
        {!unavailable && (
          <button
            className="add-media"
            aria-label={`Add ${entry.name} to timeline`}
            title="Add to timeline"
            onClick={() => void addContentMedia(entry)}
          >
            <Plus size={13} />
          </button>
        )}
        <div className="media-name">{entry.name}</div>
      </div>
    </FavoriteCard>
  );
});

/** Ready-to-use music, sound effects, elements and backgrounds from the content library. */
export function BundledLibrary({ tab }: { tab: 'Media' | 'Audio' }) {
  const { search } = useEditor();
  const { entries } = useContentLibrary();
  const matchesFavorite = useFavoriteFilter('content');
  const query = search.trim().toLowerCase();
  const sections = tabSections[tab].map((section) => ({
    section,
    items: entries
      .filter(
        (e) =>
          matchesFavorite(e.id) &&
          e.section === section &&
          (!query || `${e.name} ${e.category}`.toLowerCase().includes(query)),
      )
      .sort(compareNames),
  }));
  if (!sections.some((s) => s.items.length)) return null;
  return (
    <div className="bundled-library">
      {sections
        .filter((s) => s.items.length)
        .map(({ section, items }) => (
          <section key={section} aria-label={sectionTitles[section]}>
            <h3 className="bundled-section-title">
              {sectionTitles[section]} <span>{items.length}</span>
            </h3>
            <div className="media-grid">
              {items.map((entry) => (
                <BundledCard key={entry.id} entry={entry} />
              ))}
            </div>
          </section>
        ))}
    </div>
  );
}
