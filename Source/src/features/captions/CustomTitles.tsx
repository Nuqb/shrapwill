import { FavoriteCard, useFavoriteFilter } from '../library/Favorites';
import { titleInkStyle } from '../inspector/title/titlePaint';
import { compareNames } from '../../displayOrder';
import { useId, useState } from 'react';
import { EllipsisVertical } from 'lucide-react';
import { ask } from '@tauri-apps/plugin-dialog';
import { useEditor } from '../../app/EditorContext';
import { editTitleLibrary, type Preset } from '../../services/desktop/captions';
import { useLibraryDrag } from '../libraryDrag/LibraryDragProvider';
import { formatOf } from '../inspector/title/titleFormat';
import { useTitleLibrary } from './useTitleLibrary';
import { dropdownMotion } from '../motion/expandCollapse';
import './captions.css';

function CustomTitleCard({ preset }: { preset: Preset }) {
  // A voice profile's text follows the profile, so it is renamed and removed there.
  const managed = preset.kind === 'voice';
  const { addTitle, previewTitle, titlePreset, notify } = useEditor();
  const menuId = useId();
  const drag = useLibraryDrag();
  const [name, setName] = useState<string | null>(null);
  const { title, seconds } = preset.value;
  const id = 'custom:' + preset.id;
  const rename = async () => {
    if (!name?.trim()) return;
    await editTitleLibrary({ type: 'rename_preset', id: preset.id, name });
    setName(null);
  };
  const remove = async () => {
    if (
      await ask(`Delete “${preset.name}” from Custom Titles?`, {
        title: 'Delete preset',
        kind: 'warning',
      })
    ) {
      await editTitleLibrary({ type: 'delete_preset', id: preset.id });
    }
  };
  return (
    <div className="caption-preset-card">
      <button
        className={`preset-card title-preset ${titlePreset === id ? 'selected-preset' : ''}`}
        aria-pressed={titlePreset === id}
        title="Click to preview · Drag or double-click to insert"
        onClick={() => void previewTitle(preset)}
        onDoubleClick={() => void addTitle(id)}
        onClickCapture={drag.captureClick}
        onDragStart={(event) => event.preventDefault()}
        onPointerDown={(event) =>
          drag.start(event, {
            type: 'title',
            id,
            name: preset.name,
            kind: 'video',
            duration: seconds,
          })
        }
      >
        <div className="preset-art">
          <span style={{ ...titleInkStyle(title), fontFamily: formatOf(title).fontFamily }}>
            {title.text}
          </span>
        </div>
        <strong>{preset.name}</strong>
      </button>
      {name === null ? (
        <>
          <button
            className="custom-title-actions"
            type="button"
            popoverTarget={menuId}
            aria-label={`Actions for ${preset.name}`}
          >
            <EllipsisVertical size={16} />
          </button>
          <div
            className="custom-title-menu"
            id={menuId}
            ref={dropdownMotion}
            popover="auto"
            onClick={(event) => event.currentTarget.hidePopover()}
          >
            <button onClick={() => void addTitle(id)}>Insert</button>
            {!managed && <button onClick={() => setName(preset.name)}>Rename</button>}
            {!managed && (
              <button
                className="delete-preset"
                onClick={() => void remove().catch((error) => notify(String(error)))}
              >
                Delete
              </button>
            )}
          </div>
        </>
      ) : (
        <form
          className="caption-inline"
          onSubmit={(event) => {
            event.preventDefault();
            void rename().catch((error) => notify(String(error)));
          }}
        >
          <input
            autoFocus
            onFocus={(event) => event.target.select()}
            aria-label="Preset name"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button disabled={!name.trim()}>Save</button>
          <button type="button" onClick={() => setName(null)}>
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}

type CustomTitlesProps = {
  search: string;
  /** Saved titles, or the caption text of voice profiles. */
  kind?: 'title' | 'voice';
};

export function CustomTitles({ search, kind = 'title' }: CustomTitlesProps) {
  const label = kind === 'voice' ? 'Voice Profiles' : 'Custom Titles';
  const empty =
    kind === 'voice'
      ? 'Change a voice profile’s caption text in Voice Profiles to reuse it here.'
      : 'Save an editable title from the inspector to reuse it here.';
  const matchesFavorite = useFavoriteFilter('Titles');
  const { library, error } = useTitleLibrary();
  const presets =
    library?.presets
      .filter(
        (preset) =>
          preset.kind === kind &&
          matchesFavorite('custom:' + preset.id) &&
          preset.name.toLowerCase().includes(search.trim().toLowerCase()),
      )
      .sort(compareNames) ?? [];
  return (
    <section className="preset-results caption-library-page" aria-label={label}>
      {error && <p role="alert">{error}</p>}
      {library && presets.length === 0 && (
        <p className="preset-empty">
          {search.trim() ? 'No titles here match this search.' : empty}
        </p>
      )}
      <div className="preset-grid">
        {presets.map((preset) => (
          <FavoriteCard
            scope="Titles"
            key={preset.id}
            id={'custom:' + preset.id}
            name={preset.name}
          >
            <CustomTitleCard preset={preset} />
          </FavoriteCard>
        ))}
      </div>
    </section>
  );
}
