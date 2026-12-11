import { useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { overlayMotion } from '../overlays/motion';
import { useDialogFocus } from '../settings/useDialogFocus';

export function CaptionDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useDialogFocus();
  const heading = useId();
  return createPortal(
    <div ref={overlayMotion} className="modal-backdrop">
      <section
        ref={dialog}
        className="dialog caption-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Tab') return;
          event.stopPropagation();
          if (event.key !== 'Escape') return;
          event.preventDefault();
          onClose();
        }}
      >
        <div className="dialog-heading">
          <h2 id={heading}>{title}</h2>
          <button aria-label={`Close ${title}`} onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {children}
      </section>
    </div>,
    document.body,
  );
}
