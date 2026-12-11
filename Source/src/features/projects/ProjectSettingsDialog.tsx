import { useState, useEffect, useRef } from 'react';
import { useEditor } from '../../app/EditorContext';
import { aspectLabel, aspectRatios, dimensions, frameRates } from './format';

export function ProjectSettingsDialog() {
  const { p, edit, setProjectSettingsOpen } = useEditor();
  const dialog = useRef<HTMLDialogElement>(null);
  const [size, setSize] = useState({ width: p.width, height: p.height });
  const initialRate = `${p.fps.num}/${p.fps.den}`;
  const [rate, setRate] = useState(initialRate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ratio = aspectLabel(size.width, size.height);
  const shortEdge = Math.min(size.width, size.height);
  const close = () => setProjectSettingsOpen(false);
  useEffect(() => {
    dialog.current?.showModal();
    return () => document.getElementById('menu-file')?.focus();
  }, []);
  async function apply() {
    if (busy) return;
    const [num, den] = rate.split('/').map(Number);
    setBusy(true);
    if (await edit({ type: 'project_settings', ...size, fps: { num, den } })) close();
    else {
      setError(
        'Could not apply this format. Check the dimensions or try a higher frame rate for short clips.',
      );
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="dialog project-format-dialog"
      aria-labelledby="project-format-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void apply();
        }}
      >
        <h2 id="project-format-heading">Project Settings</h2>
        <fieldset disabled={busy}>
          <label className="form-label">
            Aspect ratio
            <select
              value={ratio}
              onChange={(e) => setSize(dimensions(e.target.value, shortEdge || 1080))}
            >
              {Array.from(new Set([...aspectRatios, ratio])).map((r) => (
                <option key={r} value={r}>
                  {r || 'Custom'}
                </option>
              ))}
            </select>
          </label>
          <label className="form-label">
            Resolution
            <select
              value={shortEdge}
              onChange={(e) => setSize(dimensions(ratio || '16:9', Number(e.target.value)))}
            >
              {Array.from(new Set([720, 1080, 2160, shortEdge]))
                .sort((a, b) => a - b)
                .map((edge) => {
                  const d = dimensions(ratio || '16:9', edge);
                  return (
                    <option key={edge} value={edge}>
                      {d.width} × {d.height}
                    </option>
                  );
                })}
            </select>
          </label>
          <div className="format-dimensions">
            {(['width', 'height'] as const).map((key) => (
              <label key={key} className="form-label">
                {key === 'width' ? 'Width' : 'Height'} (px)
                <input
                  type="number"
                  required
                  min={64}
                  max={7680}
                  step={2}
                  value={size[key] || ''}
                  onChange={(e) => setSize({ ...size, [key]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          <label className="form-label">
            Frame rate
            <select value={rate} onChange={(e) => setRate(e.target.value)}>
              {Array.from(new Set([...frameRates, initialRate])).map((r) => {
                const [num, den] = r.split('/').map(Number);
                return (
                  <option key={r} value={r}>
                    {Number((num / den).toFixed(3))} fps
                  </option>
                );
              })}
            </select>
          </label>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="dialog-footer">
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Apply
          </button>
        </div>
      </form>
    </dialog>
  );
}
