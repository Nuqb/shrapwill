// Settings > AI agent with generated data; no keys, network calls or changes to other apps.
// ?mode=fresh starts with everything off and no key.
import { mockIPC } from '@tauri-apps/api/mocks';
import type { AssistantView } from '../src/services/desktop/assistant';
import type { McpClients } from '../src/services/desktop/mcp';

const fresh = new URLSearchParams(location.search).get('mode') === 'fresh';
const server = 'C:\Users\Sam\AppData\Roaming\studio.cutline.editor\mcp\shrapwill-mcp.exe';
const view: AssistantView = {
  settings: {
    enabled: !fresh,
    provider: 'openai',
    providers: { openai: { model: 'gpt-6.1-terra', endpoint: '', keySource: '' } },
    allowFootage: false,
    confirmRisky: true,
    maxSteps: 50,
    effort: 'high',
    externalApps: !fresh,
  },
  providers: [
    {
      id: 'anthropic',
      name: 'Anthropic Claude',
      defaultModel: 'claude-opus-5-5',
      keyUrl: 'console.anthropic.com',
      environment: ['ANTHROPIC_API_KEY'],
      captionKey: false,
      needsEndpoint: false,
      keyRequired: true,
    },
    {
      id: 'openai',
      name: 'OpenAI',
      defaultModel: 'gpt-6.1',
      keyUrl: 'platform.openai.com/api-keys',
      environment: ['OPENAI_API_KEY'],
      captionKey: true,
      needsEndpoint: false,
      keyRequired: true,
    },
    {
      id: 'compatible',
      name: 'OpenAI-compatible server',
      defaultModel: '',
      keyUrl: '',
      environment: [],
      captionKey: false,
      needsEndpoint: true,
      keyRequired: false,
    },
  ],
  keys: {
    anthropic: { saved: false, captions: false, environment: 'ANTHROPIC_API_KEY' },
    openai: { saved: !fresh, captions: true, environment: null },
    compatible: { saved: false, captions: false, environment: null },
  },
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
};
const client = (id: string, name: string, state: McpClients['clients'][number]['state']) => ({
  id,
  name,
  state,
  file: `C:\Users\Sam\.${id}\mcp.json`,
  problem:
    state === 'unreadable'
      ? 'mcp.json could not be read (line 3), so it was left unchanged.'
      : null,
  restart: `Restart ${name}.`,
});
const clients: McpClients = {
  server,
  problem: null,
  clients: [
    client('claude-desktop', 'Claude Desktop', 'added'),
    client('claude-code', 'Claude Code', 'missing'),
    client('cursor', 'Cursor', 'outdated'),
    client('codex', 'Codex', 'missing'),
    client('vscode', 'VS Code (Copilot)', 'notFound'),
    client('windsurf', 'Windsurf', 'notFound'),
  ],
  snippet: '{}',
  claudeCommand: `claude mcp add --scope user shrapwill -- "${server}"`,
};

Object.assign(window, { isTauri: true });
mockIPC(async (command, args) => {
  const input = args as Record<string, unknown>;
  await new Promise((resolve) => setTimeout(resolve, 150));
  if (command === 'assistant_settings') return view;
  if (command === 'set_assistant_settings') {
    view.settings = input.settings as AssistantView['settings'];
    return view;
  }
  if (command === 'set_assistant_key' || command === 'remove_assistant_key') {
    view.keys[input.provider as string].saved = command === 'set_assistant_key';
    return view;
  }
  if (command === 'assistant_models') return ['gpt-6.1-terra', 'gpt-6.1', 'gpt-6.1-mini'];
  if (command === 'test_assistant') return 'Connected to OpenAI (gpt-6.1-terra).';
  if (command === 'mcp_clients') return clients;
  if (command === 'mcp_change_client') {
    const found = clients.clients.find((c) => c.id === input.id)!;
    found.state = input.add ? 'added' : 'missing';
    return clients;
  }
  if (command === 'plugin:event|listen') return 1;
  return null;
});

const { createRoot } = await import('react-dom/client');
const { default: SettingsDialog } = await import('../src/features/settings/SettingsDialog');
const { defaultBindings } = await import('../src/shortcuts');
await import('../src/style.css');

createRoot(document.getElementById('root')!).render(
  <SettingsDialog
    bindings={defaultBindings()}
    onSave={() => {}}
    onClose={() => {}}
    initialCategory="agent"
  />,
);
