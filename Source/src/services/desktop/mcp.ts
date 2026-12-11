// The connection outside AI apps (Claude, Codex, Cursor...) use through shrapwill-mcp.exe.
// Rust listens on a local pipe; each call arrives here as an `mcp-request` event and is
// answered with `replyMcp`. See src-tauri/src/mcp.
import { call, desktop, events } from './client';

export type McpRequest = { key: string; tool: string; input: unknown; client: string };
export type McpResult = { text: string; images: string[]; isError: boolean };

/** Publishes the catalog and starts listening; returns calls that are still waiting. */
export const startMcp = (catalog: unknown) => call<McpRequest[]>('mcp_start', { catalog });
export const stopMcp = () => call<void>('mcp_stop');
export const replyMcp = (key: string, result: McpResult) =>
  call<void>('mcp_reply', { key, ...result });
export const progressMcp = (key: string, text: string) => call<void>('mcp_progress', { key, text });
/** Brings the window forward when an outside AI app needs approval. */
export const mcpAttention = () => call<void>('mcp_attention');

/** Calls `onRequest` for each call and `onCancel` when the AI app cancels one. */
export async function listenMcp(
  onRequest: (request: McpRequest) => void,
  onCancel: (key: string) => void,
) {
  if (!desktop) return () => {};
  const stopRequests = await events<McpRequest>('mcp-request', (event) => onRequest(event.payload));
  const stopCancels = await events<string>('mcp-cancel', (event) => onCancel(event.payload));
  return () => {
    stopRequests();
    stopCancels();
  };
}

export type McpClientState = 'notFound' | 'missing' | 'added' | 'outdated' | 'unreadable';
export type McpClient = {
  id: string;
  name: string;
  state: McpClientState;
  file: string;
  problem: string | null;
  restart: string;
};
export type McpClients = {
  /** shrapwill-mcp.exe in the data folder, when it could be put in place. */
  server: string | null;
  /** Why it could not. */
  problem: string | null;
  clients: McpClient[];
  /** A config any MCP app accepts. */
  snippet: string;
  claudeCommand: string;
};

export const mcpClients = () => call<McpClients>('mcp_clients');
/** Adds Shrapwill to an AI app's MCP settings, or removes it. */
export const changeMcpClient = (id: string, add: boolean) =>
  call<McpClients>('mcp_change_client', { id, add });
