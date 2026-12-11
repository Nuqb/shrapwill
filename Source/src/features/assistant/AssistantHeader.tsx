import { useEffect, useState } from 'react';
import { Bot, SquarePen, X } from 'lucide-react';
import { useEditor } from '../../app/EditorContext';
import { useAssistantControls } from './AssistantContext';
import { activity } from './conversation';
import type { AgentStatus } from './useAgentStatus';

/** Seconds since the agent started working, updated each second. */
function useElapsed(running: boolean) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    setSeconds(0);
    if (!running) return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return seconds;
}

const clock = (seconds: number) =>
  seconds < 60
    ? `${seconds} s`
    : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** The panel title, with what the agent is doing now or which model it uses. */
export function AssistantHeader({
  status,
  openSettings,
}: {
  status: AgentStatus;
  openSettings: () => void;
}) {
  const { setAssistantOpen } = useEditor();
  const { items, running, pending, preparing, reset } = useAssistantControls();
  const elapsed = useElapsed(running);
  const label = status.enabled ? status.label || 'Choose a model' : 'Off · Turn on in Settings';
  return (
    <header className="assistant-header">
      <Bot size={17} />
      <div>
        <strong>Henry</strong>
        {running ? (
          <span className={`assistant-activity${pending ? ' waiting' : ''}`} role="status">
            <i aria-hidden="true" />
            <span>{activity(items, preparing, !!pending)}</span>
            {elapsed >= 2 && <small>{clock(elapsed)}</small>}
          </span>
        ) : (
          <button
            type="button"
            className="assistant-status"
            title="Change provider or model"
            onClick={openSettings}
          >
            {label}
          </button>
        )}
      </div>
      <button
        type="button"
        title="New chat"
        aria-label="New chat"
        disabled={running || !items.length}
        onClick={reset}
      >
        <SquarePen size={15} />
      </button>
      <button
        type="button"
        title="Close"
        aria-label="Close"
        onClick={() => setAssistantOpen(false)}
      >
        <X size={16} />
      </button>
    </header>
  );
}
