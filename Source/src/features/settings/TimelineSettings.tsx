import { useState } from 'react';
import { Check, MousePointer2, SquareChevronDown, type LucideIcon } from 'lucide-react';
import { readZoomAnchor, saveZoomAnchor, type ZoomAnchor } from '../../services/timelineZoom';
import {
  isTitleUpdateMode,
  readTitleUpdateMode,
  saveTitleUpdateMode,
  titleUpdateModes,
} from '../../services/textTrackDefaults';

const options: { id: ZoomAnchor; name: string; detail: string; Icon: LucideIcon }[] = [
  {
    id: 'playhead',
    name: 'Playhead',
    detail: 'Zoom stays on the playhead',
    Icon: SquareChevronDown,
  },
  {
    id: 'pointer',
    name: 'Mouse pointer',
    detail: 'Zoom into what you point at',
    Icon: MousePointer2,
  },
];

/** A tiny timeline showing which point Ctrl + wheel zoom keeps in place. */
function ZoomPreview({ anchor }: { anchor: ZoomAnchor }) {
  return (
    <span className={`zoom-preview zoom-preview-${anchor}`} aria-hidden="true">
      <span className="zoom-preview-ruler" />
      <span className="zoom-preview-row">
        <span />
        <span />
      </span>
      <span className="zoom-preview-row">
        <span />
      </span>
      <span className="zoom-preview-anchor">
        {anchor === 'pointer' ? <MousePointer2 size={16} /> : <span />}
      </span>
    </span>
  );
}

export function TimelineSettings() {
  const [anchor, setAnchor] = useState(readZoomAnchor);
  const [error, setError] = useState('');
  const choose = (id: ZoomAnchor) => {
    try {
      saveZoomAnchor(id);
      setAnchor(id);
      setError('');
    } catch {
      setError('This setting could not be saved. Please try again.');
    }
  };
  return (
    <div className="appearance-settings">
      <h3>Ctrl + mouse wheel zoom</h3>
      <div className="zoom-anchor-grid" role="radiogroup" aria-label="Ctrl + mouse wheel zoom">
        {options.map(({ id, name, detail, Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={anchor === id}
            className="zoom-anchor-card"
            onClick={() => choose(id)}
          >
            <ZoomPreview anchor={id} />
            <span className="zoom-anchor-name">
              <Icon size={15} />
              {name}
              {id === 'playhead' && <small>Default</small>}
              {anchor === id && <Check className="zoom-anchor-check" size={15} />}
            </span>
            <span className="zoom-anchor-detail">{detail}</span>
          </button>
        ))}
      </div>
      <TitleUpdateSetting />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function TitleUpdateSetting() {
  const [mode, setMode] = useState(readTitleUpdateMode);
  const [error, setError] = useState('');
  const choose = (value: string) => {
    if (!isTitleUpdateMode(value)) return;
    try {
      saveTitleUpdateMode(value);
      setMode(value);
      setError('');
    } catch {
      setError('This setting could not be saved. Please try again.');
    }
  };
  return (
    <label className="form-label">
      When text track defaults change
      <select value={mode} onChange={(e) => choose(e.target.value)}>
        {Object.entries(titleUpdateModes).map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      {error && <span role="alert">{error}</span>}
    </label>
  );
}
