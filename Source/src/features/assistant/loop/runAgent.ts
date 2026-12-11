// The agent loop: sends the conversation, runs the tools the model asks for, and
// repeats until the model answers, the step limit is reached or the user stops it.
// It has no React or desktop dependencies so it can be tested with a fake provider.
import type {
  Message,
  Part,
  Reply,
  SendRequest,
  StreamEvent,
  Usage,
} from '../../../services/desktop/assistant';
import type { AgentContext, Capability } from '../capabilities/types';
import { executeTool, toolResult, type ToolResult } from '../tools/execute';

export type LoopEvent =
  | { kind: 'text'; text: string }
  | { kind: 'toolStarted'; name: string }
  | { kind: 'step'; id: string; name: string; input: Record<string, unknown> }
  | { kind: 'stepDone'; id: string; result: string; isError: boolean; declined?: boolean }
  | { kind: 'reply'; message: Message }
  | { kind: 'usage'; usage: Usage }
  | { kind: 'notice'; text: string };

export type LoopDeps = {
  send: (request: SendRequest, onEvent: (event: StreamEvent) => void) => Promise<Reply>;
  cancel: (requestId: string) => Promise<void>;
  tools: Capability[];
  context: AgentContext;
  /** Asks the user to approve a risky step. */
  confirm: (capability: Capability, input: Record<string, unknown>) => Promise<boolean>;
  system: string;
  maxSteps: number;
  confirmRisky: boolean;
  onEvent: (event: LoopEvent) => void;
  newId?: () => string;
};

export type LoopResult = {
  messages: Message[];
  outcome: 'done' | 'stopped' | 'limit' | 'refused' | 'length' | 'failed';
  error?: string;
};

type ToolCall = Extract<Part, { type: 'toolCall' }>;

/** Adds the user's words, joining them to a trailing user turn so roles keep alternating. */
export function withUserText(history: Message[], text: string): Message[] {
  const last = history.at(-1);
  if (last?.role === 'user')
    return [...history.slice(0, -1), { ...last, parts: [...last.parts, { type: 'text', text }] }];
  return [...history, { role: 'user', parts: [{ type: 'text', text }] }];
}

/** Removes pictures from earlier turns, for when footage access was turned off. */
export function withoutPictures(history: Message[]): Message[] {
  return history.map((message) => ({
    ...message,
    parts: message.parts
      .filter((part) => part.type !== 'image')
      .map((part) => (part.type === 'toolResult' ? { ...part, images: [] } : part)),
  }));
}

function resultPart(call: ToolCall, result: ToolResult): Part {
  return {
    type: 'toolResult',
    id: call.id,
    name: call.name,
    content: result.text,
    images: result.images,
    isError: result.isError,
  };
}

async function runTools(deps: LoopDeps, calls: ToolCall[]) {
  const results: Part[] = [];
  for (const call of calls) {
    deps.onEvent({
      kind: 'step',
      id: call.id,
      name: call.name,
      input: (call.input ?? {}) as Record<string, unknown>,
    });
    const result = await executeTool(deps, call);
    deps.onEvent({
      kind: 'stepDone',
      id: call.id,
      result: result.text,
      isError: result.isError,
      declined: result.declined,
    });
    results.push(resultPart(call, result));
  }
  return results;
}

/** Sends one request; Stop cancels it at the provider. */
async function sendOnce(deps: LoopDeps, messages: Message[]) {
  const id = deps.newId?.() ?? crypto.randomUUID();
  const stop = () => void deps.cancel(id).catch(() => {});
  deps.context.signal.addEventListener('abort', stop, { once: true });
  try {
    const request: SendRequest = {
      id,
      system: deps.system,
      messages,
      tools: deps.tools.map(({ name, description, schema }) => ({ name, description, schema })),
    };
    return await deps.send(request, (event) => deps.onEvent(event));
  } finally {
    deps.context.signal.removeEventListener('abort', stop);
  }
}

type Step = { messages: Message[]; outcome?: LoopResult['outcome'] };

/** Sends the conversation once and runs the tools the reply asks for. */
async function step(deps: LoopDeps, history: Message[]): Promise<Step> {
  const reply = await sendOnce(deps, history);
  const messages = [...history, reply.message];
  deps.onEvent({ kind: 'reply', message: reply.message });
  deps.onEvent({ kind: 'usage', usage: reply.usage });
  if (reply.stop === 'refusal') {
    deps.onEvent({ kind: 'notice', text: reply.notice ?? 'The model declined this request.' });
    return { messages, outcome: 'refused' };
  }
  const calls = reply.message.parts.filter((part): part is ToolCall => part.type === 'toolCall');
  if (!calls.length)
    return reply.stop === 'paused'
      ? { messages }
      : { messages, outcome: reply.stop === 'length' ? 'length' : 'done' };
  // A reply cut off by the length limit may hold incomplete tool input; never run it.
  const results =
    reply.stop === 'length'
      ? calls.map((call) => resultPart(call, toolResult(CUT_OFF, true)))
      : await runTools(deps, calls);
  return { messages: [...messages, { role: 'user', parts: results }] };
}

const CUT_OFF =
  'Your reply was cut off before this tool call was complete, so it did not run. Send it again with less input, splitting large edits into several calls.';

/** Runs one user request to completion, in the agent's draft of the project. */
export async function runAgent(
  history: Message[],
  text: string,
  deps: LoopDeps,
): Promise<LoopResult> {
  let messages = withUserText(history, text);
  try {
    for (let count = 0; count < deps.maxSteps; count++) {
      if (deps.context.signal.aborted) return { messages, outcome: 'stopped' };
      const result = await step(deps, messages);
      messages = result.messages;
      if (result.outcome) return { messages, outcome: result.outcome };
    }
    deps.onEvent({
      kind: 'notice',
      text: `Stopped after ${deps.maxSteps} steps (the limit in Settings).`,
    });
    return { messages, outcome: 'limit' };
  } catch (problem) {
    if (deps.context.signal.aborted) return { messages, outcome: 'stopped' };
    const error = problem instanceof Error ? problem.message : String(problem);
    return { messages, outcome: 'failed', error };
  }
}
