import { Channel } from '@tauri-apps/api/core';
import type { Snapshot } from '../../types';
import { call, events, type Workspace } from './client';

/** One of the AI providers the agent can use. */
export type AssistantProvider = {
  id: string;
  name: string;
  defaultModel: string;
  keyUrl: string;
  /** Environment variables checked for an existing key, in order. */
  environment: string[];
  /** Whether the caption transcription key can be reused. */
  captionKey: boolean;
  needsEndpoint: boolean;
  keyRequired: boolean;
};

export type KeySource = '' | 'saved' | 'captions' | 'environment';

export type ProviderChoice = { model: string; endpoint: string; keySource: KeySource };

export type AssistantSettings = {
  enabled: boolean;
  provider: string;
  providers: Record<string, ProviderChoice>;
  /** Lets the agent send preview frames and fresh transcripts to the provider. */
  allowFootage: boolean;
  /** Asks before saving, exporting, opening projects and changing settings. */
  confirmRisky: boolean;
  maxSteps: number;
  effort: string;
  /** Lets outside AI apps (Claude, Codex, Cursor...) use Shrapwill through MCP. */
  externalApps: boolean;
};

/** Which key sources a provider can use. Keys themselves never reach the interface. */
export type KeySources = { saved: boolean; captions: boolean; environment: string | null };

export type AssistantView = {
  settings: AssistantSettings;
  providers: AssistantProvider[];
  keys: Record<string, KeySources>;
  efforts: string[];
};

export type Part =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string }
  | { type: 'toolCall'; id: string; name: string; input: unknown; invalid?: string }
  | {
      type: 'toolResult';
      id: string;
      name: string;
      content: string;
      images: string[];
      isError: boolean;
    };

export type RawTurn = { provider: string; model: string; content: unknown };

export type Message = { role: 'user' | 'assistant'; parts: Part[]; raw?: RawTurn };

export type ToolSpec = { name: string; description: string; schema: Record<string, unknown> };

export type SendRequest = { id: string; system: string; messages: Message[]; tools: ToolSpec[] };

export type Usage = { inputTokens: number; outputTokens: number; cachedTokens: number };

export type Reply = {
  message: Message;
  stop: 'end' | 'tools' | 'length' | 'refusal' | 'paused';
  notice?: string;
  usage: Usage;
};

export type StreamEvent = { kind: 'text'; text: string } | { kind: 'toolStarted'; name: string };

export type FieldDoc = { name: string; kind: string; doc: string };
export type EditDoc = {
  name: string;
  summary: string;
  fields: FieldDoc[];
  example: string | null;
  /** The dedicated tool for edits that need prepared media. */
  tool: string | null;
};
export type PropertyDoc = { key: string; doc: string };
export type AssistantReference = { edits: EditDoc[]; properties: PropertyDoc[] };

export type EditBatchResult = {
  applied: number;
  failure: { index: number; message: string } | null;
  snapshot: Snapshot;
};

export const assistantChanged = 'shrapwill-assistant-changed';

function changed(view: AssistantView) {
  window.dispatchEvent(new Event(assistantChanged));
  return view;
}

export const getAssistant = () => call<AssistantView>('assistant_settings');
export const saveAssistant = (settings: AssistantSettings) =>
  call<AssistantView>('set_assistant_settings', { settings }).then(changed);
export const saveAssistantKey = (provider: string, key: string) =>
  call<AssistantView>('set_assistant_key', { provider, key }).then(changed);
export const removeAssistantKey = (provider: string) =>
  call<AssistantView>('remove_assistant_key', { provider }).then(changed);
export const listAssistantModels = () => call<string[]>('assistant_models');
export const testAssistant = () => call<string>('test_assistant');
export const cancelAssistant = (id: string) => call<void>('assistant_cancel', { id });

/** Sends the conversation to the chosen provider and reports progress while it streams. */
export function sendToAssistant(request: SendRequest, onEvent: (event: StreamEvent) => void) {
  const events = new Channel<StreamEvent>();
  events.onmessage = onEvent;
  return call<Reply>('assistant_send', { request, events });
}

export const assistantReference = () => call<AssistantReference>('assistant_reference');
/** Applies edits in order, stopping at the first one the editor rejects. */
export const applyAssistantEdits = (edits: unknown[], workspace?: Workspace) =>
  call<EditBatchResult>('assistant_edits', { edits, workspace });
/** Changes only the named properties of a clip. */
export const patchClipProperties = (
  id: string,
  patch: Record<string, unknown>,
  workspace?: Workspace,
) => call<Snapshot>('edit_properties_patch', { id, patch, workspace });

export type JobUpdate = { id: string; status: string; progress: number; message: string | null };

/**
 * Resolves when a background job finishes and rejects when it fails or is cancelled.
 * `known` reports a status already received, for jobs that finish before listening starts.
 */
export async function waitForJob(
  id: string,
  options: {
    signal: AbortSignal;
    progress?: (value: number) => void;
    known?: () => JobUpdate | undefined;
  },
) {
  let settled = false;
  let unlisten = () => {};
  let abort = () => {};
  const finished = new Promise<JobUpdate>((resolve, reject) => {
    const check = (job: JobUpdate | undefined) => {
      if (!job || job.id !== id) return;
      if (job.status === 'running') return options.progress?.(job.progress);
      if (job.status === 'complete') resolve(job);
      else reject(Error(job.message || `The job was ${job.status}.`));
    };
    abort = () => reject(Error('Stopped.'));
    if (options.signal.aborted) return abort();
    options.signal.addEventListener('abort', abort, { once: true });
    void events<JobUpdate>('job', ({ payload }) => check(payload)).then((stop) => {
      if (settled) return stop();
      unlisten = stop;
      check(options.known?.());
    }, reject);
  });
  try {
    return await finished;
  } finally {
    settled = true;
    unlisten();
    options.signal.removeEventListener('abort', abort);
  }
}

/** Applies one edit of any kind, including those that need prepared media. */
export const applyEdit = (
  operation: { type: string } & Record<string, unknown>,
  workspace?: Workspace,
) => call<Snapshot>('edit', { operation, workspace });

/** Copies, cuts, pastes or duplicates clips; returns the snapshot and the new selection. */
export const clipboardEdit = (
  request: { direction: string; ids: string[]; frame: number; targetTrack: string | null },
  workspace?: Workspace,
) => call<{ snapshot: Snapshot; selected: string[] }>('clipboard', { ...request, workspace });

/** Builds playback proxies for newly added media. */
export const preparePreview = (quality: number, mediaIds: string[], workspace?: Workspace) =>
  call<void>('prepare_preview', { quality, mediaIds, workspace });

/** Starts importing files; returns the job id. */
export const startImport = (paths: string[], quality: number, workspace?: Workspace) =>
  call<string>('import_media', { paths, quality, workspace });
/** Starts pointing missing media at a file; returns the job id. */
export const startRelink = (
  mediaId: string,
  path: string,
  quality: number,
  workspace?: Workspace,
) => call<string>('relink_media', { mediaId, path, quality, workspace });

/** Writes the project's captions as a SubRip file. */
export const exportSrt = (path: string) => call<void>('export_srt', { path });
/** Starts an empty project; the caller confirms unsaved changes first. */
export const createProject = (
  name: string,
  size: { width: number; height: number },
  fps: { num: number; den: number },
) => call<Snapshot>('new_project', { name, ...size, fps });
