// Connects capabilities to the agent's draft of the project for one request.
// `editorContext` is shared by the chat panel and outside AI apps; `agentContext`
// adds the chat's questions.
import type { MutableRefObject } from 'react';
import {
  assistantReference,
  type AssistantReference,
  type AssistantSettings,
} from '../../services/desktop/assistant';
import { draftState } from '../../services/desktop/client';
import type { Snapshot } from '../../types';
import type { AgentContext, AgentView, Capability, Editor, Question } from './capabilities/types';
import { settle } from './capabilities/wait';

export type PendingQuestion =
  | { kind: 'confirm'; text: string; answer: (approved: boolean) => void }
  | { kind: 'ask'; question: Question; answer: (text: string) => void };

export type RequestSetup = {
  /** The latest editor controller, updated on every render. */
  live: MutableRefObject<Editor>;
  /** The newest draft snapshot a command returned. */
  latest: MutableRefObject<Snapshot | undefined>;
  /** The agent's selection and playhead, kept between requests. */
  view: MutableRefObject<AgentView>;
  signal: AbortSignal;
  settings: AssistantSettings;
  setPending: (pending: PendingQuestion | undefined) => void;
  /** Shows progress on the running step; `waiting` marks it as waiting for the user. */
  progress: (text: string, waiting?: boolean) => void;
  /** Shows the user's answer to a question in the chat. */
  answered: (text: string) => void;
};

let reference: Promise<AssistantReference> | undefined;
/** The edit and property reference never changes while the app runs. */
const loadReference = () => (reference ??= assistantReference());

const revision = (snap: Snapshot) => snap.sequence ?? snap.revision;

/** The newer of two draft snapshots; a different draft session always wins. */
function newest(mine: Snapshot | undefined, stored: Snapshot | undefined) {
  if (!mine || !stored) return mine ?? stored;
  if (mine.sessionId !== stored.sessionId) return stored;
  return revision(mine) > revision(stored) ? mine : stored;
}

/** Starts the agent's view at the user's selection and playhead. */
export function userView(editor: Editor): AgentView {
  const { selected, selectedTracks, frame } = editor.ref.current;
  return { selected: [...selected], selectedTracks: [...selectedTracks], frame };
}

/** Waits for the user's answer; Stop answers with `stopped`. */
function waitForUser<T>(
  setup: RequestSetup,
  stopped: T,
  show: (answer: (value: T) => void) => void,
) {
  setup.progress('waiting for you', true);
  return new Promise<T>((resolve) => {
    const answer = (value: T) => {
      setup.setPending(undefined);
      setup.progress('');
      resolve(value);
    };
    setup.signal.addEventListener('abort', () => answer(stopped), { once: true });
    show(answer);
  });
}

/** What a request needs from the editor, whoever makes it. */
export type EditorSetup = {
  live: MutableRefObject<Editor>;
  latest: MutableRefObject<Snapshot | undefined>;
  view: MutableRefObject<AgentView>;
  signal: AbortSignal;
  settings: AssistantSettings;
  progress: (text: string) => void;
};

/** A capability context without the chat; questions fail with `ask`'s message. */
export function editorContext(
  setup: EditorSetup,
  ask: AgentContext['ask'] = () => Promise.reject(new Error('Questions are not available here.')),
): AgentContext {
  const { live, latest, view } = setup;
  return {
    editor: () => live.current,
    workspace: 'draft',
    snapshot: async () => {
      await settle();
      const found = newest(latest.current, draftState.latest());
      return found ?? (await draftState.resync());
    },
    apply: async (snapshot) => {
      latest.current = newest(latest.current, snapshot);
      return snapshot;
    },
    view: () => view.current,
    setView: (next) => {
      view.current = { ...view.current, ...next };
    },
    settings: setup.settings,
    reference: loadReference,
    signal: setup.signal,
    progress: setup.progress,
    ask,
  };
}

export function agentContext(setup: RequestSetup): AgentContext {
  return editorContext(setup, (question) =>
    waitForUser(setup, '(The user stopped the request.)', (answer) =>
      setup.setPending({
        kind: 'ask',
        question,
        answer: (text) => {
          setup.answered(text);
          answer(text);
        },
      }),
    ),
  );
}

/** Asks the user to approve a risky step. */
export function confirmStep(setup: RequestSetup) {
  return (capability: Capability, input: Record<string, unknown>) =>
    waitForUser(setup, false, (answer) =>
      setup.setPending({
        kind: 'confirm',
        text: capability.summary?.(input) ?? capability.name,
        answer,
      }),
    );
}
