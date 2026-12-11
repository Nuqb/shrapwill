import { Check, Search, Type, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { Preset } from '../../services/desktop/captions';
import { formatOf } from '../inspector/title/titleFormat';
import { titleInkStyle } from '../inspector/title/titlePaint';
import { overlayMotion } from '../overlays/motion';
import './text-track-defaults.css';

type PickerProps = {
  titles: Preset[];
  current?: Preset;
  apply: (preset: Preset) => void;
};

export function TrackTitlePicker({
  titles,
  current,
  apply,
  disabled,
}: PickerProps & { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="track-title-row">
      {current && (
        <div className="track-title-current">
          <small>Custom title</small>
          <strong title={current.name}>{current.name}</strong>
        </div>
      )}
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {!current && <Type size={14} />}
        {current ? 'Change' : 'Use Custom Title'}
      </button>
      {open && !disabled && (
        <TitlePickerDialog
          titles={titles}
          current={current}
          apply={apply}
          close={() => setOpen(false)}
        />
      )}
    </div>
  );
}

/** Lists longer than this get a search field. */
const SEARCH_FROM = 6;

/** Modal list of saved custom titles; picking one calls `apply` and closes. */
export function TitlePickerDialog({
  titles,
  current,
  apply,
  close,
}: PickerProps & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const shown = titles.filter((preset) => preset.name.toLowerCase().includes(query));
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="track-title-dialog"
      aria-labelledby="track-title-picker-heading"
      onCancel={close}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
    >
      <section ref={overlayMotion} className="track-title-sheet">
        <header>
          <h2 id="track-title-picker-heading">Use Custom Title</h2>
          <button type="button" aria-label="Close" onClick={close}>
            <X size={16} />
          </button>
        </header>
        {titles.length > SEARCH_FROM && (
          <label className="search-box track-title-search">
            <Search size={13} aria-hidden="true" />
            <input
              autoFocus
              aria-label="Search custom titles"
              placeholder="Search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        )}
        {shown.length ? (
          <ul>
            {shown.map((preset) => {
              const { title } = preset.value;
              return (
                <li key={preset.id}>
                  <button
                    type="button"
                    aria-current={preset.id === current?.id || undefined}
                    onClick={() => {
                      apply(preset);
                      close();
                    }}
                  >
                    <span className="track-title-sample" aria-hidden="true">
                      <span
                        style={{ ...titleInkStyle(title), fontFamily: formatOf(title).fontFamily }}
                      >
                        Aa
                      </span>
                    </span>
                    <span>{preset.name}</span>
                    {preset.id === current?.id && <Check size={16} />}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>
            {titles.length
              ? 'No custom titles match this search.'
              : 'No saved custom titles yet. Use the save button in the panel header to create one.'}
          </p>
        )}
      </section>
    </dialog>
  );
}
