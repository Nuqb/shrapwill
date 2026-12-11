// Connects the runner to the desktop bridge and to the editor. See McpHost.
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { beginDraft } from '../../../services/desktop/agentDraft';
import { assistantChanged, getAssistant } from '../../../services/desktop/assistant';
import { desktop } from '../../../services/desktop/client';
import {
  listenMcp,
  mcpAttention,
  progressMcp,
  replyMcp,
  startMcp,
  stopMcp,
  type McpRequest,
} from '../../../services/desktop/mcp';
import type { Snapshot } from '../../../types';
import { editorContext, userView } from '../agentContext';
import type { AgentView, Capability, Editor } from '../capabilities/types';
import { buildCatalog } from './catalog';
import type { Approval } from './ExternalApproval';
import { createRunner } from './runner';

type Runner = ReturnType<typeof createRunner>;
const quietly = (promise: Promise<unknown>) => void promise.catch(() => {});

/** Shows the approval in Shrapwill, brings the window forward and tells the AI app why it waits. */
function approver(show: (approval: Approval | undefined) => void) {
  return (
    request: McpRequest,
    capability: Capability,
    input: Record<string, unknown>,
    signal: AbortSignal,
  ) =>
    new Promise<boolean>((resolve) => {
      const answer = (approved: boolean) => {
        show(undefined);
        resolve(approved);
      };
      signal.addEventListener('abort', () => answer(false), { once: true });
      quietly(progressMcp(request.key, 'Waiting for the user to approve this in Shrapwill'));
      quietly(mcpAttention());
      const text = capability.summary?.(input) ?? capability.name;
      show({ client: request.client, text, answer });
    });
}

function useRunner(live: RefObject<Editor>, show: (approval: Approval | undefined) => void) {
  return useMemo(() => {
    const latest: { current: Snapshot | undefined } = { current: undefined };
    const view: { current: AgentView } = {
      current: { selected: [], selectedTracks: [], frame: 0 },
    };
    let draft: string | undefined;
    return createRunner({
      settings: () => getAssistant().then((view) => view.settings),
      context: (request, signal, settings) =>
        editorContext({
          live,
          latest,
          view,
          signal,
          settings,
          progress: (text) => text && quietly(progressMcp(request.key, text)),
        }),
      confirm: approver(show),
      reply: replyMcp,
      // An app's calls share one draft and one view; a new draft starts at the user's.
      begin: async (request) => {
        const { snapshot } = await beginDraft(request.client);
        if (snapshot.sessionId === draft) return;
        draft = snapshot.sessionId;
        view.current = userView(live.current);
      },
      showEditor: () => live.current.setLauncher(false),
    });
  }, [live, show]);
}

/** Listens while the user allows outside AI apps, and publishes the current tool catalog. */
function useBridge(runner: Runner, live: RefObject<Editor>) {
  useEffect(() => {
    if (!desktop) return;
    let stopListening = () => {};
    let active = true;
    const sync = async () => {
      const { settings } = await getAssistant();
      if (!settings.externalApps) return stopMcp();
      const waiting = await startMcp(buildCatalog(settings));
      waiting.forEach((request) => void runner.enqueue(request));
    };
    const resync = () =>
      void sync().catch((problem: unknown) =>
        live.current.notify(problem instanceof Error ? problem.message : String(problem)),
      );
    void listenMcp(
      (request) => void runner.enqueue(request),
      (key) => runner.cancel(key),
    ).then((stop) => {
      if (active) {
        stopListening = stop;
        resync();
      } else stop();
    });
    window.addEventListener(assistantChanged, resync);
    return () => {
      active = false;
      stopListening();
      window.removeEventListener(assistantChanged, resync);
    };
  }, [runner, live]);
}

/** Runs calls from outside AI apps; returns the approval waiting for the user, if any. */
export function useMcpHost(editor: Editor) {
  const live = useRef(editor);
  live.current = editor;
  const [approval, setApproval] = useState<Approval>();
  const runner = useRunner(live, setApproval);
  useBridge(runner, live);
  return approval;
}
