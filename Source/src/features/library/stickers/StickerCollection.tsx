import { FavoriteCard, useFavoriteFilter } from '../Favorites';
import { memo, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { assetUrl } from '../../../bridge';
import { useEditor } from '../../../app/EditorContext';
import { useLibraryActions } from '../LibraryActionsContext';
import type { Sticker, StickerCategory, StickerLibrary } from '../../../services/desktop/stickers';
import { useLibraryDrag } from '../../libraryDrag/LibraryDragProvider';
import { CategoryNavigation } from '../CategoryNavigation';
import { libraryPath, visibleItems } from '../local/catalog';
import { useIncrementalCount, useLocalLibrary } from '../local/useLocalLibrary';
import { loadStickerLibrary } from '../../../services/desktop/stickers';

function StickerArt({ sticker, root }: { sticker: Sticker; root: string }) {
  const [hovered, setHovered] = useState(false);
  const [playing, setPlaying] = useState(false);
  const still = sticker.thumbnail ?? (sticker.kind === 'image' ? sticker.file : undefined);
  // The thumbnail stays until the video shows its first frame; transparent stickers then
  // hide it so the two pictures never overlap.
  return (
    <div
      className="preset-art sticker-art"
      onPointerEnter={() => setHovered(sticker.kind === 'video')}
      onPointerLeave={() => {
        setHovered(false);
        setPlaying(false);
      }}
    >
      {still && !playing && (
        <img src={assetUrl(libraryPath(root, still))} alt="" loading="lazy" draggable={false} />
      )}
      {hovered && (
        <video
          className={playing ? 'live' : undefined}
          src={assetUrl(libraryPath(root, sticker.file))}
          preload="auto"
          autoPlay
          muted
          loop
          playsInline
          onPlaying={() => setPlaying(true)}
        />
      )}
    </div>
  );
}

const StickerCard = memo(function StickerCard({
  sticker,
  root,
}: {
  sticker: Sticker;
  root: string;
}) {
  const { addSticker } = useLibraryActions();
  const drag = useLibraryDrag();
  return (
    <div
      className="preset-card sticker-preset"
      title={sticker.name}
      onDoubleClick={() => void addSticker(sticker.id)}
      onClickCapture={drag.captureClick}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if ((e.target as Element).closest('.add-media')) return;
        drag.start(e, {
          type: 'sticker',
          id: sticker.id,
          name: sticker.name,
          kind: 'video',
          duration: 5,
        });
      }}
    >
      <StickerArt sticker={sticker} root={root} />
      <button
        className="add-media"
        aria-label={`Add ${sticker.name} to timeline`}
        title="Add to timeline"
        onClick={() => void addSticker(sticker.id)}
      >
        <Plus size={13} />
      </button>
      <strong>{sticker.name}</strong>
    </div>
  );
});

function StickerResults({ library }: { library: StickerLibrary }) {
  const { search } = useEditor();
  const [category, setCategory] = useState<StickerCategory | null>(null);
  const matchesFavorite = useFavoriteFilter('stickers');
  const visible = useMemo(
    () =>
      visibleItems(library.stickers, library.categories, category, search).filter((item) =>
        matchesFavorite(item.id),
      ),
    [library, category, search, matchesFavorite],
  );
  const { count, sentinel } = useIncrementalCount(visible.length, `${category?.id}:${search}`);
  return (
    <div className="preset-collection sidebar-categories sticker-collection">
      <CategoryNavigation
        label="Stickers"
        categories={library.categories}
        selected={category?.id || 'all'}
        onSelect={setCategory}
      />
      <div className="preset-results">
        <p className="preset-count" aria-live="polite">
          {visible.length} of {library.stickers.length} stickers
        </p>
        {visible.length ? (
          <div className="preset-grid sticker-grid">
            {visible.slice(0, count).map((sticker) => (
              <FavoriteCard scope="stickers" key={sticker.id} id={sticker.id} name={sticker.name}>
                <StickerCard sticker={sticker} root={library.root} />
              </FavoriteCard>
            ))}
            {count < visible.length && <div ref={sentinel} className="sticker-more" />}
          </div>
        ) : (
          <p className="preset-empty">
            {search.trim()
              ? 'No stickers match this search in this category.'
              : 'No stickers are available in this category.'}
          </p>
        )}
      </div>
    </div>
  );
}

export function StickerCollection() {
  const state = useLocalLibrary('stickers', loadStickerLibrary);
  if (state.status === 'ready') return <StickerResults library={state.library} />;
  return (
    <p className="preset-empty sticker-status">
      {state.status === 'loading'
        ? 'Loading stickers…'
        : state.status === 'error'
          ? `The sticker library could not be read. ${state.message}`
          : 'The sticker library is not installed. Place the Stickers folder beside Shrapwill to add animated stickers.'}
    </p>
  );
}
