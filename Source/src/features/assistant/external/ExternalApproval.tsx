import { useEffect, useRef } from 'react';
import { ShieldQuestion } from 'lucide-react';

export type Approval = { client: string; text: string; answer: (approved: boolean) => void };

/**
 * Asks the user to allow a risky step an outside AI app wants to take. Esc denies. It can
 * appear while the user is typing, so the dialog itself takes focus, not Allow: a stray
 * Enter must never approve a save or export.
 */
export function ExternalApproval({ approval }: { approval: Approval }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      approval.answer(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [approval]);
  return (
    <div
      ref={box}
      className="external-approval"
      role="alertdialog"
      aria-label="Approval needed"
      tabIndex={-1}
    >
      <div className="assistant-card">
        <p className="assistant-card-title">
          <ShieldQuestion size={15} /> {approval.client} wants to:
        </p>
        <p className="assistant-card-body">{approval.text}</p>
        <div className="assistant-card-actions">
          <button type="button" className="primary" onClick={() => approval.answer(true)}>
            Allow
          </button>
          <button type="button" onClick={() => approval.answer(false)}>
            Deny
          </button>
        </div>
      </div>
    </div>
  );
}
