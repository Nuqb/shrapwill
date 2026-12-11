import { useEffect, useRef, useState } from 'react';
import { useEditor } from '../../app/EditorContext';

export function ProjectDetails({ close }: { close: () => void }) {
  const { p, snap, chooseProjectLocation, applyProjectDetails } = useEditor();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(p.name);
  const [path, setPath] = useState(snap.path);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function apply() {
    if (!name.trim() || busy) return;
    setBusy(true);
    if (await applyProjectDetails(name.trim(), path)) close();
    else setBusy(false);
  }
  return (
    <dialog
      className="dialog project-details"
      ref={dialog}
      aria-labelledby="project-details-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void apply();
        }}
      >
        <h2 id="project-details-heading">Project details</h2>
        <label>
          Project name
          <input
            autoFocus
            maxLength={120}
            value={name}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Project location
          <input readOnly value={path || ''} placeholder="Unsaved project" />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            const picked = await chooseProjectLocation(name.trim() || p.name);
            if (picked) setPath(picked);
          }}
        >
          Choose location…
        </button>
        <div className="dialog-footer">
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !name.trim()}>
            Apply
          </button>
        </div>
      </form>
    </dialog>
  );
}
