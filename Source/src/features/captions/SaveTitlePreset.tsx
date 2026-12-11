import { Check, Save } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { editTitleLibrary } from '../../services/desktop/captions';
import type { Title, TitlePicture } from '../../types';
import { overlayMotion } from '../overlays/motion';
import { Checkbox } from '../fields/Checkbox';
import './save-title-preset.css';

type PresetSource = {
  title: Title;
  name: string;
  seconds: number;
  placement: { x: number; y: number };
  picture?: TitlePicture;
};

const exampleText = 'Example text';

export function SaveTitlePreset(source: PresetSource) {
  const [panel, setPanel] = useState<Element | null>(null);
  const [saved, setSaved] = useState(false);
  const label = source.title.caption ? 'Save Caption Style' : 'Save as Custom Title';
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), 2400);
    return () => window.clearTimeout(timer);
  }, [saved]);
  return (
    <>
      <button
        type="button"
        className="title-preset-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={(event) => {
          setSaved(false);
          setPanel(event.currentTarget.closest('.inspector'));
        }}
      >
        {saved ? <Check size={16} /> : <Save size={16} />}
        <span className="title-preset-status" role="status">
          {saved && 'Preset saved.'}
        </span>
      </button>
      {panel &&
        createPortal(
          <PresetDialog
            source={source}
            close={(success) => {
              setSaved(success);
              setPanel(null);
            }}
          />,
          panel,
        )}
    </>
  );
}

function PresetDialog({
  source,
  close,
}: {
  source: PresetSource;
  close: (saved: boolean) => void;
}) {
  const { title, name, seconds, placement } = source;
  const caption = Boolean(title.caption);
  const dialog = useRef<HTMLDialogElement>(null);
  const [label, setLabel] = useState(caption ? '' : name.slice(0, 80));
  const [includeText, setIncludeText] = useState(Boolean(title.text.trim()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  async function save() {
    if (!label.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await editTitleLibrary({
        type: 'save_preset',
        name: label.trim(),
        kind: caption ? 'caption' : 'title',
        value: {
          title: !caption && !includeText ? { ...title, text: exampleText } : title,
          seconds,
          x: placement.x,
          y: placement.y,
          picture: caption ? undefined : source.picture,
        },
      });
      close(true);
    } catch (problem) {
      setError(String(problem));
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="title-preset-dialog"
      aria-labelledby="save-preset-heading"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close(false);
      }}
      onClick={(event) => {
        if (event.target === dialog.current && !busy) close(false);
      }}
    >
      <form
        className="title-preset-form"
        ref={overlayMotion}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 id="save-preset-heading">{caption ? 'Save caption style' : 'Save custom title'}</h2>
        <label className="form-label">
          Preset name
          <input
            autoFocus
            maxLength={80}
            value={label}
            disabled={busy}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        {!caption && (
          <Checkbox
            className="title-preset-wording"
            checked={includeText}
            disabled={busy}
            onChange={setIncludeText}
          >
            Include current text
            <small>When off, previews and new titles use “{exampleText}”.</small>
          </Checkbox>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={() => close(false)}>
            Cancel
          </button>
          <button className="primary" disabled={!label.trim() || busy}>
            Save
          </button>
        </footer>
      </form>
    </dialog>
  );
}
