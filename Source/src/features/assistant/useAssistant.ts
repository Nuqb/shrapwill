import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor } from '../../app/EditorContext';
import {
  beginDraft,
  draftFinished,
  draftStatus,
  takeDraftOutcome,
  type DraftOutcome,
} from '../../services/desktop/agentDraft';
import {
  cancelAssistant,
  getAssistant,
  sendToAssistant,
  type AssistantSettings,
  type Message,
} from '../../services/desktop/assistant';
import type { Snapshot } from '../../types';
import { agentActivity, claimAgent, releaseAgent, type Activity } from './activity';
import {
  agentContext,
  confirmStep,
  userView,
  type PendingQuestion,
  type RequestSetup,
} from './agentContext';
import { availableCapabilities } from './capabilities';
import { agentView } from './capabilities/project';
import type { AgentView, Editor } from './capabilities/types';
import { useChatLog } from './useChatLog';
import {
  runAgent,
  withoutPictures,
  type LoopDeps,
  type LoopEvent,
  type LoopResult,
} from './loop/runAgent';
import { draftNote, stateNote, systemPrompt } from './loop/systemPrompt';

export type { PendingQuestion } from './agentContext';

const outcomeNotices: Partial<Record<LoopResult['outcome'], string>> = {
  stopped: 'Stopped.',
  length: 'The reply was cut short because it was too long.',
};

/** An error notice, with Try again and, for key or provider problems, Open settings. */
function failureNotice(error: string, text: string) {
  const settings = /key|401|403|unauthori[sz]ed|forbidden|settings|model|endpoint/i.test(error);
  return { text: error, tone: 'error' as const, retry: text, settings };
}

/** Why a message cannot start while another AI is working. */
function busyText() {
  const activity = agentActivity();
  const who = activity?.kind === 'external' ? activity.client : 'Another AI app';
  return `${who} is using Shrapwill right now. Send your message again when it finishes.`;
}

function loopDeps(setup: RequestSetup, onEvent: (event: LoopEvent) => void): LoopDeps {
  const { settings } = setup;
  return {
    send: sendToAssistant,
    cancel: cancelAssistant,
    tools: availableCapabilities(settings),
    context: agentContext(setup),
    confirm: confirmStep(setup),
    system: systemPrompt(settings),
    maxSteps: settings.maxSteps,
    confirmRisky: settings.confirmRisky,
    onEvent,
  };
}

/**
 * Opens or continues Henry's draft for a request, starting from the user's selection
 * and playhead, and describes the draft and what happened to earlier changes.
 */
async function startDraft(setup: RequestSetup) {
  const status = await draftStatus();
  const { skipped } = await beginDraft('Henry');
  setup.view.current = userView(setup.live.current);
  const state = stateNote(await agentView(agentContext(setup)));
  const draft = draftNote(takeDraftOutcome(), status.active && status.changed, skipped);
  return [state, draft].filter(Boolean).join('\n');
}

/** Runs the agent for the chat panel and keeps the conversation for the open project. */
export function useAssistant() {
  const editor = useEditor() as Editor;
  const live = useRef(editor);
  live.current = editor;
  const latest = useRef<Snapshot | undefined>(undefined);
  const view = useRef<AgentView>({ selected: [], selectedTracks: [], frame: 0 });
  const history = useRef<Message[]>([]);
  const controller = useRef<AbortController | undefined>(undefined);
  const chat = useChatLog();
  const [pending, setPending] = useState<PendingQuestion>();
  const [running, setRunning] = useState(false);
  const projectId = editor.snap.project.id;
  const clear = () => {
    history.current = [];
    chat.clear();
  };

  // The chat records what the user did with the changes.
  useEffect(() => {
    const record = (event: Event) => {
      if (!history.current.length) return;
      const outcome = (event as CustomEvent<DraftOutcome>).detail;
      const text =
        outcome.kind === 'discarded'
          ? 'You discarded these changes.'
          : `You accepted ${outcome.applied} ${outcome.applied === 1 ? 'change' : 'changes'}${outcome.skipped.length ? `; ${outcome.skipped.length} that conflicted with your edits were left out` : ''}.`;
      chat.notice({ text, tone: 'info' });
    };
    window.addEventListener(draftFinished, record);
    return () => window.removeEventListener(draftFinished, record);
  }, []);

  // A conversation is about one project.
  useEffect(() => {
    if (!controller.current) clear();
  }, [projectId]);

  const run = async (text: string, settings: AssistantSettings, abort: AbortController) => {
    const activity: Activity = { kind: 'chat', stop: () => abort.abort() };
    if (!claimAgent(activity)) {
      controller.current = undefined;
      chat.notice({ text: busyText(), tone: 'error', retry: text });
      return;
    }
    setRunning(true);
    try {
      const setup: RequestSetup = {
        live,
        latest,
        view,
        signal: abort.signal,
        settings,
        setPending,
        progress: chat.progress,
        answered: chat.user,
      };
      if (!settings.allowFootage) history.current = withoutPictures(history.current);
      const note = await startDraft(setup);
      const message = `${note}\n\n${text}`;
      const result = await runAgent(history.current, message, loopDeps(setup, chat.onEvent));
      history.current = result.messages;
      const outcome = outcomeNotices[result.outcome];
      if (result.error) chat.notice(failureNotice(result.error, text));
      else if (outcome) chat.notice({ text: outcome, tone: 'info' });
    } finally {
      releaseAgent(activity);
      controller.current = undefined;
      setPending(undefined);
      setRunning(false);
    }
  };

  const send = useCallback(async (text: string) => {
    if (controller.current || !text.trim()) return;
    // Claimed before any wait, so a second message cannot start a parallel request.
    const abort = new AbortController();
    controller.current = abort;
    chat.user(text);
    const settings = await getAssistant()
      .then((view) => view.settings)
      .catch(() => undefined);
    if (settings?.enabled) return run(text, settings, abort);
    controller.current = undefined;
    chat.notice({
      text: 'Henry is off. Turn him on and choose a provider in Settings.',
      tone: 'error',
      settings: true,
    });
  }, []);

  const stop = useCallback(() => controller.current?.abort(), []);
  const reset = useCallback(() => {
    if (!controller.current) clear();
  }, []);
  const { items, usage, preparing } = chat;
  return { items, pending, running, usage, preparing, send, stop, reset };
}

export type AssistantControls = ReturnType<typeof useAssistant>;
