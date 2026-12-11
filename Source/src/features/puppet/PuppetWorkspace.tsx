import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Maximize2, Minimize2, ScanLine } from 'lucide-react';
import { enterEditorFullscreen } from '../../services/desktop/window';

export function PuppetWorkspace({
  expanded,
  expand,
  children,
  name,
}: {
  expanded: boolean;
  expand: (value: boolean) => void;
  children: ReactNode;
  name: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!expanded) return;
    const element = dialog.current!;
    element.showModal();
    const restore = enterEditorFullscreen();
    return () => {
      restore();
      element.close();
      queueMicrotask(() => opener.current?.focus());
    };
  }, [expanded]);
  const header = (
    <header className="puppet-heading">
      <ScanLine size={17} />
      <div>
        <strong>{expanded ? 'Puppet editor' : 'Pin map'}</strong>
        {expanded && <span>{name}</span>}
      </div>
      <button
        ref={expanded ? undefined : opener}
        type="button"
        aria-label={expanded ? 'Close expanded editor' : 'Expand pin editor'}
        title={expanded ? 'Exit full screen (Esc)' : 'Open full-screen puppet editor'}
        onClick={() => expand(!expanded)}
      >
        {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>
    </header>
  );
  return expanded ? (
    <dialog
      ref={dialog}
      className="puppet-dialog"
      aria-label="Puppet editor"
      onCancel={(e) => {
        e.preventDefault();
        expand(false);
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {header}
      {children}
    </dialog>
  ) : (
    <div className="puppet-inspector">
      {header}
      {children}
    </div>
  );
}
