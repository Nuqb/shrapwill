import { AlertTriangle, Plus, RotateCcw, Undo2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { commands, displayBinding, type ActionId } from '../../shortcuts';
import type { ShortcutRecorder } from './useShortcutRecorder';
import { reassignWarning } from './shortcutReassign';

type Props = {
  id: ActionId;
  bindings: string[];
  recorder: ShortcutRecorder;
  onRemove: (index: number) => void;
};

/** One command in the shortcut list, with inline recording and reassignment notices. */
export function ShortcutRow({ id, bindings, recorder, onRemove }: Props) {
  const { recording } = recorder;
  const listeningAt = recording?.id === id ? recording.index : -1;
  const name = commands[id].name;
  return (
    <div className={`shortcut-row ${listeningAt >= 0 ? 'recording' : ''}`} data-command={id}>
      <div>
        <strong>{name}</strong>
        <span>{commands[id].category}</span>
      </div>
      <div className="shortcut-row-assignments">
        <div className="shortcut-bindings">
          {bindings.map((value, index) =>
            index === listeningAt ? (
              <ListeningChip key={`listen-${index}`} recorder={recorder} name={name} />
            ) : (
              <BindingChip
                key={`${index}-${value}`}
                label={displayBinding(value)}
                name={name}
                onChange={() => recorder.start({ id, index })}
                onRemove={() => onRemove(index)}
              />
            ),
          )}
          {listeningAt === bindings.length && <ListeningChip recorder={recorder} name={name} />}
          {!bindings.length && listeningAt < 0 && <span className="unassigned">Unassigned</span>}
          {listeningAt !== bindings.length && (
            <button
              className="add-shortcut"
              disabled={bindings.length >= 8}
              aria-label={`Add shortcut for ${name}`}
              title="Add shortcut"
              onClick={() => recorder.start({ id, index: bindings.length })}
            >
              <Plus size={14} />
            </button>
          )}
          <button
            className="reset-shortcut"
            aria-label={`Reset ${name} shortcuts`}
            title="Reset to default"
            onClick={() => recorder.assign(id, [...commands[id].defaults])}
          >
            <RotateCcw size={13} />
          </button>
        </div>
        {listeningAt >= 0 && recorder.problem && (
          <p className="shortcut-row-problem" role="alert">
            {recorder.problem}
          </p>
        )}
        <ReassignWarning id={id} recorder={recorder} />
      </div>
    </div>
  );
}

function BindingChip({
  label,
  name,
  onChange,
  onRemove,
}: {
  label: string;
  name: string;
  onChange: () => void;
  onRemove: () => void;
}) {
  return (
    <span className="shortcut-chip">
      <button aria-label={`Change ${name} shortcut ${label}`} onClick={onChange}>
        {label}
      </button>
      <button aria-label={`Remove ${label} from ${name}`} onClick={onRemove}>
        <X size={11} />
      </button>
    </span>
  );
}

function ListeningChip({ recorder, name }: { recorder: ShortcutRecorder; name: string }) {
  const listener = useRef<HTMLButtonElement>(null);
  useEffect(() => listener.current?.focus(), []);
  return (
    <span className="shortcut-chip listening">
      <button
        ref={listener}
        aria-label={`Listening for a ${name} shortcut. Press keys, or Escape to cancel.`}
        onBlur={recorder.cancel}
      >
        {recorder.held && <span>{recorder.held}+</span>}
        <span className="listening-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </button>
      <button
        aria-label="Cancel shortcut recording"
        onMouseDown={(event) => event.preventDefault()}
        onClick={recorder.cancel}
      >
        <X size={11} />
      </button>
    </span>
  );
}

/** Explains a shortcut that just moved between commands, on both affected rows. */
function ReassignWarning({ id, recorder }: { id: ActionId; recorder: ShortcutRecorder }) {
  const { notice } = recorder;
  if (!notice) return null;
  const text = reassignWarning(notice.id, notice.moved, id);
  if (!text) return null;
  return (
    <p className="shortcut-reassigned" role="status">
      <AlertTriangle size={13} />
      <span>{text}</span>
      {notice.id === id && (
        <button onClick={recorder.undoNotice}>
          <Undo2 size={11} /> Undo
        </button>
      )}
      <button aria-label="Dismiss" onClick={recorder.dismissNotice}>
        <X size={11} />
      </button>
    </p>
  );
}
