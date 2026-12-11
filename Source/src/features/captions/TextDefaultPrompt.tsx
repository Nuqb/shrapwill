import { useLayoutEffect, useRef, useState } from 'react';
import { Checkbox } from '../fields/Checkbox';

export function TextDefaultPrompt({
  trackName,
  choose,
  cancel,
}: {
  trackName: string;
  choose: (existing: boolean, remember: boolean) => void;
  cancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [remember, setRemember] = useState(false);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="track-title-dialog"
      aria-labelledby="text-default-question"
      onCancel={cancel}
    >
      <div className="track-title-sheet text-default-question">
        <h2 id="text-default-question">Apply to existing titles?</h2>
        <p>
          Update existing titles and captions on <strong>{trackName}</strong> with the changed
          settings?
        </p>
        <Checkbox checked={remember} onChange={setRemember}>
          Don’t ask again
        </Checkbox>
        <div className="dialog-actions">
          <button type="button" onClick={() => choose(false, remember)}>
            New titles only
          </button>
          <button type="button" className="primary" onClick={() => choose(true, remember)}>
            Apply to existing
          </button>
        </div>
      </div>
    </dialog>
  );
}
