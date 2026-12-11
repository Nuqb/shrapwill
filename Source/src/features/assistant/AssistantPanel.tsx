import { useRef, useState } from 'react';
import { useEditor } from '../../app/EditorContext';
import { useAssistantControls } from './AssistantContext';
import { AssistantComposer } from './AssistantComposer';
import { AssistantHeader } from './AssistantHeader';
import { AssistantMessages } from './AssistantMessages';
import { useAgentStatus } from './useAgentStatus';

const examples = [
  'Remove the long pauses from the interview',
  'Add a title "Day one" at the start with a fade in',
  'Make this a vertical 1080×1920 video',
  'Give every clip the same warm film look',
];

const tokens = (count: number) =>
  count >= 1000 ? `${Math.round(count / 100) / 10}k` : String(count);

function EmptyChat({
  enabled,
  openSettings,
  choose,
}: {
  enabled: boolean;
  openSettings: () => void;
  choose: (text: string) => void;
}) {
  if (!enabled)
    return (
      <div className="assistant-empty">
        <p className="assistant-empty-title">Edit by asking</p>
        <p>
          Describe a change and Henry makes it in your project: cuts, titles, effects, audio,
          captions and export. Connect your own Anthropic, OpenAI, Google Gemini or local model to
          start.
        </p>
        <button type="button" className="primary" onClick={openSettings}>
          Set up Henry
        </button>
      </div>
    );
  return (
    <div className="assistant-empty">
      <p className="assistant-empty-title">What should we edit?</p>
      <p>
        Henry works on a copy of the open project while you keep editing. Review his changes, then
        accept them as one undo step or discard them.
      </p>
      <p className="assistant-empty-label">Try</p>
      {examples.map((example) => (
        <button key={example} type="button" onClick={() => choose(example)}>
          {example}
        </button>
      ))}
    </div>
  );
}

/** The AI agent's chat, docked at the right of the editor. */
export function AssistantPanel() {
  const { setSettingsOpen, setSettingsSection } = useEditor();
  const assistant = useAssistantControls();
  const status = useAgentStatus();
  const [draft, setDraft] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  /** Puts an example in the message box to edit or send. */
  const choose = (text: string) => {
    setDraft(text);
    box.current?.focus();
  };
  const openSettings = () => {
    setSettingsSection('agent');
    setSettingsOpen(true);
  };
  const { usage } = assistant;
  const used = usage.inputTokens + usage.outputTokens;
  return (
    <aside className="assistant-panel" aria-label="Henry">
      <AssistantHeader status={status} openSettings={openSettings} />
      {assistant.items.length ? (
        <AssistantMessages />
      ) : (
        <EmptyChat enabled={status.enabled} openSettings={openSettings} choose={choose} />
      )}
      {used > 0 && (
        <div className="assistant-actions">
          <span title="Tokens used in this chat: sent, received, and reused from the provider's cache">
            {tokens(usage.inputTokens)} in · {tokens(usage.outputTokens)} out
            {usage.cachedTokens ? ` · ${tokens(usage.cachedTokens)} cached` : ''}
          </span>
        </div>
      )}
      <AssistantComposer disabled={!status.enabled} draft={draft} setDraft={setDraft} box={box} />
    </aside>
  );
}
