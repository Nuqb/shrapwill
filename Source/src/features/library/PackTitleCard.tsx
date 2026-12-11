import { memo } from 'react';
import { useLibraryActions } from './LibraryActionsContext';
import { useLibraryDrag } from '../libraryDrag/LibraryDragProvider';
import { packTitleNotice, packTitleStyle, type PackTitle } from './packTitles';
import { useVisibleBlobUrl } from './usePackTitles';

/** A layered title from the content pack, shown with its cover image. */
export const PackTitleCard = memo(function PackTitleCard({ title }: { title: PackTitle }) {
  const { titlePreset, previewTitle, addTitle } = useLibraryActions();
  const drag = useLibraryDrag();
  const cover = useVisibleBlobUrl<HTMLDivElement>(title.cover);
  const style = packTitleStyle(title.id);
  const unavailable = !title.template;
  const seconds = title.template?.duration ?? 5;
  return (
    <button
      className={`preset-card title-preset pack-title ${titlePreset === style ? 'selected-preset' : ''}`}
      aria-pressed={titlePreset === style}
      disabled={unavailable}
      title={packTitleNotice(title)}
      onClick={() => void previewTitle(style)}
      onDoubleClick={() => void addTitle(style)}
      onClickCapture={drag.captureClick}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) =>
        unavailable
          ? undefined
          : drag.start(e, {
              type: 'title',
              id: style,
              name: title.name,
              kind: 'video',
              duration: seconds,
            })
      }
    >
      <div className="preset-art" ref={cover.ref}>
        {cover.url ? <img src={cover.url} alt="" loading="lazy" draggable={false} /> : null}
        {unavailable ? <span className="pack-title-unavailable">Unavailable</span> : null}
      </div>
      <strong>{title.name}</strong>
    </button>
  );
});
