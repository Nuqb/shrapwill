import { useLayoutEffect, useRef } from 'react';

type Props = {
  /** How many of the new captions overlap something already on their track. */
  count: number;
  total: number;
  resolve: (existing: 'replace' | 'keep' | null) => void;
};

/** Asks what to do when generated captions would land on captions that are already there. */
export function CaptionConflictPrompt({ count, total, resolve }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="track-title-dialog"
      aria-labelledby="caption-conflict-question"
      onCancel={() => resolve(null)}
    >
      <div className="track-title-sheet text-default-question">
        <h2 id="caption-conflict-question">Replace existing captions?</h2>
        <p>
          {count === 1 ? '1 new caption overlaps' : `${count} of the ${total} new captions overlap`}{' '}
          captions that are already on the track. Replace those, or keep them and add only the new
          captions that fit around them?
        </p>
        <div className="dialog-actions">
          <button type="button" onClick={() => resolve(null)}>
            Cancel
          </button>
          <button type="button" onClick={() => resolve('keep')}>
            Keep existing
          </button>
          <button type="button" className="primary" onClick={() => resolve('replace')}>
            Replace existing
          </button>
        </div>
      </div>
    </dialog>
  );
}
