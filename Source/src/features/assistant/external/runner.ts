// Runs calls from outside AI apps one at a time, with the same tools, checks and
// approvals as the built-in agent. Project changes go to the agent's draft, which the
// user reviews. Kept free of React and desktop code so it can be tested with fakes.
import type { AssistantSettings } from '../../../services/desktop/assistant';
import type { McpRequest, McpResult } from '../../../services/desktop/mcp';
import { claimAgent, releaseAgent, type Activity } from '../activity';
import type { AgentContext, Capability } from '../capabilities/types';
import { executeTool, toolResult } from '../tools/execute';
import { externalCapabilities } from './catalog';

/** Tools that work from the start screen, without the editor or a draft. */
const withoutEditor = new Set([
  'list_recent_projects',
  'open_project',
  'new_project',
  'read_manual',
  'describe_edit',
  'describe_properties',
  'search_catalog',
  'change_setting',
]);

export const STOPPED = 'Stopped by the user in Shrapwill.';
export const BUSY =
  "Henry, Shrapwill's built-in AI agent, is working right now. Try again when it finishes.";
const OFF = 'The user turned off access for other AI apps in Shrapwill.';

export type RunnerDeps = {
  settings: () => Promise<AssistantSettings>;
  context: (request: McpRequest, signal: AbortSignal, settings: AssistantSettings) => AgentContext;
  /** Asks the user to allow a risky step; resolves false when denied or stopped. */
  confirm: (
    request: McpRequest,
    capability: Capability,
    input: Record<string, unknown>,
    signal: AbortSignal,
  ) => Promise<boolean>;
  reply: (key: string, result: McpResult) => Promise<void>;
  /** Starts or continues the agent's draft for this app. */
  begin: (request: McpRequest) => Promise<void>;
  /** Leaves the start screen so the user sees the change. */
  showEditor: () => void;
};

/** Runs one call in the agent's draft once this app holds the agent. */
async function runCall(
  deps: RunnerDeps,
  request: McpRequest,
  settings: AssistantSettings,
  signal: AbortSignal,
) {
  if (!withoutEditor.has(request.tool)) {
    deps.showEditor();
    await deps.begin(request);
  }
  const result = await executeTool(
    {
      tools: externalCapabilities(settings),
      context: deps.context(request, signal, settings),
      confirmRisky: settings.confirmRisky,
      confirm: (capability, input) => deps.confirm(request, capability, input, signal),
    },
    { name: request.tool, input: request.input },
  );
  return signal.aborted ? toolResult(STOPPED, true) : result;
}

export function createRunner(deps: RunnerDeps) {
  const running = new Map<string, AbortController>();
  let tail = Promise.resolve();
  const answer = (key: string, result: McpResult) => deps.reply(key, result).catch(() => {});
  const fail = (key: string, text: string) => answer(key, { text, images: [], isError: true });

  async function run(request: McpRequest) {
    const abort = running.get(request.key)!;
    const settings = await deps.settings();
    if (!settings.externalApps) return fail(request.key, OFF);
    if (abort.signal.aborted) return;
    const activity: Activity = {
      kind: 'external',
      client: request.client,
      stop: () => abort.abort(),
    };
    if (!claimAgent(activity)) return fail(request.key, BUSY);
    try {
      await answer(request.key, await runCall(deps, request, settings, abort.signal));
    } finally {
      releaseAgent(activity);
    }
  }

  return {
    /** Queues a call; calls run in the order they arrive. */
    enqueue(request: McpRequest) {
      if (running.has(request.key)) return tail;
      running.set(request.key, new AbortController());
      tail = tail
        .then(() => run(request))
        .catch((problem) => fail(request.key, String(problem)))
        .finally(() => running.delete(request.key));
      return tail;
    },
    /** Stops a call the AI app cancelled or the user stopped. */
    cancel(key: string) {
      running.get(key)?.abort();
    },
  };
}
