import { AlertCircle, Info, RotateCw, Settings } from 'lucide-react';
import { useEditor } from '../../app/EditorContext';
import { useAssistantControls } from './AssistantContext';
import type { ChatItem } from './conversation';

/** A status or error line, with the actions that can fix it. */
export function AssistantNotice({ item }: { item: Extract<ChatItem, { kind: 'notice' }> }) {
  const { send, running } = useAssistantControls();
  const { setSettingsOpen, setSettingsSection } = useEditor();
  const error = item.tone === 'error';
  const { retry } = item;
  return (
    <div className={`assistant-notice ${item.tone}`} role={error ? 'alert' : 'status'}>
      <p>
        {error ? <AlertCircle size={14} /> : <Info size={14} />}
        <span>{item.text}</span>
      </p>
      {(retry || item.settings) && (
        <div className="assistant-notice-actions">
          {retry && (
            <button type="button" disabled={running} onClick={() => void send(retry)}>
              <RotateCw size={13} /> Try again
            </button>
          )}
          {item.settings && (
            <button
              type="button"
              onClick={() => {
                setSettingsSection('agent');
                setSettingsOpen(true);
              }}
            >
              <Settings size={13} /> Open settings
            </button>
          )}
        </div>
      )}
    </div>
  );
}
