import { useEffect, useState } from 'react';
import { Check, Copy, Plug } from 'lucide-react';
import {
  changeMcpClient,
  mcpClients,
  type McpClient,
  type McpClients,
} from '../../services/desktop/mcp';
import { AgentCard } from './AgentCard';
import type { AgentControls } from './useAgentSettings';

const stateText: Record<McpClient['state'], string> = {
  notFound: 'Not installed',
  missing: 'Not added',
  added: 'Added',
  outdated: 'Needs update',
  unreadable: "Can't read its settings",
};

/** Copies text and briefly shows that it worked. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="agent-link-button"
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : label}
    </button>
  );
}

function useExternalApps(enabled: boolean) {
  const [view, setView] = useState<McpClients>();
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  useEffect(() => {
    if (!enabled) return;
    mcpClients()
      .then(setView)
      .catch((problem) => setMessage({ text: String(problem), error: true }));
  }, [enabled]);
  const change = async (client: McpClient, add: boolean) => {
    setBusy(client.id);
    setMessage(undefined);
    try {
      setView(await changeMcpClient(client.id, add));
      const text = add
        ? `Added to ${client.name}. ${client.restart}`
        : `Removed from ${client.name}.`;
      setMessage({ text, error: false });
    } catch (problem) {
      setMessage({ text: String(problem).replace(/^Error: /, ''), error: true });
    } finally {
      setBusy('');
    }
  };
  return { view, busy, message, change };
}

type RowProps = { client: McpClient; busy: boolean; change: (add: boolean) => void };

function ClientRow({ client, busy, change }: RowProps) {
  const { state } = client;
  return (
    <li className="external-app">
      <strong>{client.name}</strong>
      <span className={`external-app-state ${state}`} title={client.problem ?? client.file}>
        {state === 'added' && <Check size={12} />}
        {stateText[state]}
      </span>
      {state === 'added' ? (
        <button
          type="button"
          className="agent-quiet-button"
          disabled={busy}
          onClick={() => change(false)}
        >
          Remove
        </button>
      ) : (
        state !== 'unreadable' && (
          <button type="button" className="primary" disabled={busy} onClick={() => change(true)}>
            {state === 'outdated' ? 'Update' : 'Add'}
          </button>
        )
      )}
    </li>
  );
}

function ClientList({ apps }: { apps: ReturnType<typeof useExternalApps> }) {
  const view = apps.view!;
  const installed = view.clients.filter((client) => client.state !== 'notFound');
  const missing = view.clients.filter((client) => client.state === 'notFound');
  return (
    <>
      {installed.length > 0 && (
        <ul className="external-app-list">
          {installed.map((client) => (
            <ClientRow
              key={client.id}
              client={client}
              busy={!!apps.busy || !view.server}
              change={(add) => void apps.change(client, add)}
            />
          ))}
        </ul>
      )}
      {missing.length > 0 && (
        <small className="agent-hint">
          Not installed: {missing.map((client) => client.name).join(', ')}
        </small>
      )}
    </>
  );
}

/** Lets Claude, Codex, Cursor and other AI apps use Shrapwill through MCP. */
export function ExternalAppsSettings({ controls }: { controls: AgentControls }) {
  const enabled = controls.view!.settings.externalApps;
  const apps = useExternalApps(enabled);
  const { view, message } = apps;
  return (
    <AgentCard
      icon={<Plug size={18} />}
      title="Other AI apps"
      detail="Let Claude, Codex, Cursor and others edit in Shrapwill."
      toggle={{
        checked: enabled,
        disabled: controls.busy,
        onChange: (externalApps) => void controls.change({ externalApps }),
      }}
    >
      {view?.problem && (
        <p role="alert" className="agent-status error">
          {view.problem}
        </p>
      )}
      {view ? (
        <ClientList apps={apps} />
      ) : (
        <small className="agent-hint">Looking for AI apps…</small>
      )}
      {message && (
        <p
          role={message.error ? 'alert' : 'status'}
          className={`agent-status${message.error ? ' error' : ''}`}
        >
          {message.text}
        </p>
      )}
      {view && (
        <div className="agent-card-foot">
          <CopyButton text={view.snippet} label="Copy config for another app" />
          <CopyButton text={view.claudeCommand} label="Copy Claude Code command" />
          <small>They see file names, not folders.</small>
        </div>
      )}
    </AgentCard>
  );
}
