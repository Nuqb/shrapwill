import type { useEditorController } from '../../../app/useEditorController';
import type { AssistantReference, AssistantSettings } from '../../../services/desktop/assistant';
import type { Workspace } from '../../../services/desktop/client';
import type { Snapshot } from '../../../types';

export type Editor = ReturnType<typeof useEditorController>;

/** What a tool gives back to the model: text, and pictures when footage access is on. */
export type ToolOutput = string | { text: string; images?: string[] };

export type Domain =
  | 'project'
  | 'editing'
  | 'library'
  | 'media'
  | 'audio'
  | 'captions'
  | 'files'
  | 'settings'
  | 'footage'
  | 'conversation';

/** A question the agent asks the user, answered in the chat. */
export type Question = { question: string; options: string[] };

/** The agent's own selection and playhead in its draft, apart from the user's. */
export type AgentView = { selected: string[]; selectedTracks: string[]; frame: number };

/**
 * Everything a capability may use. The agent works on its own draft of the project
 * (`workspace`), with its own selection and playhead (`view`); `editor()` gives the
 * user's editor for settings, preferences and files.
 */
export type AgentContext = {
  editor: () => Editor;
  /** Where the agent's project commands go. */
  workspace: Workspace;
  /** The latest snapshot of the agent's draft. */
  snapshot: () => Promise<Snapshot>;
  /** Records a snapshot returned by a draft command as the newest. */
  apply: (snapshot: Snapshot) => Promise<Snapshot>;
  view: () => AgentView;
  setView: (next: Partial<AgentView>) => void;
  settings: AssistantSettings;
  reference: () => Promise<AssistantReference>;
  signal: AbortSignal;
  progress: (text: string) => void;
  ask: (question: Question) => Promise<string>;
};

export type Capability = {
  name: string;
  domain: Domain;
  /** Shown to the model; say what it does, when to use it and what it returns. */
  description: string;
  /** JSON Schema of the input object. */
  schema: Record<string, unknown>;
  /** `confirm` pauses for the user's approval when Ask before risky actions is on. */
  risk: 'safe' | 'confirm';
  /** Only offered when the user allows footage access. */
  footage?: boolean;
  /** Only reads: changes neither the project nor files. Outside AI apps see this as a hint. */
  reads?: true;
  /** Why this tool is only offered in the in-app chat, not to outside AI apps. */
  chatOnly?: string;
  /** A short sentence describing this call for the approval card. */
  summary?: (input: Record<string, unknown>) => string;
  /** Throws a ToolError when the step cannot run now; checked before asking for approval. */
  ready?: (ctx: AgentContext) => Promise<void>;
  run: (ctx: AgentContext, input: Record<string, unknown>) => Promise<ToolOutput>;
};

/** A capability failure the model should read and correct. */
export class ToolError extends Error {}
