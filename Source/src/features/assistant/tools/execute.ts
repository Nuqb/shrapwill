// Runs one tool call with the same checks for every caller: the in-app chat loop and
// outside AI apps connected over MCP. It always returns a result, even when the call fails.
import type { AgentContext, Capability, ToolOutput } from '../capabilities/types';

/** The longest tool result passed back, in characters. */
export const MAX_RESULT = 60_000;
/** The result the AI sees when the user denies a risky step. */
export const DECLINED =
  'The user declined this step. Do not try another way to do it; ask what they want instead.';

export type ToolCallRequest = {
  name: string;
  input: unknown;
  /** Why the arguments could not be read, when they were not valid JSON. */
  invalid?: string;
};

export type ToolResult = {
  text: string;
  images: string[];
  isError: boolean;
  declined: boolean;
};

export type ExecuteDeps = {
  tools: Capability[];
  context: AgentContext;
  confirmRisky: boolean;
  /** Asks the user to approve a risky step. */
  confirm: (capability: Capability, input: Record<string, unknown>) => Promise<boolean>;
};

/** Shortens text that would flood the AI's context. */
function clip(text: string) {
  return text.length > MAX_RESULT
    ? `${text.slice(0, MAX_RESULT)}\n[Cut short: ask for less.]`
    : text;
}

export function toolResult(output: ToolOutput, isError = false): ToolResult {
  const text = typeof output === 'string' ? output : output.text;
  const images = typeof output === 'string' ? [] : (output.images ?? []);
  return { text: clip(text), images, isError, declined: isError && text === DECLINED };
}

function missingFields(capability: Capability, input: Record<string, unknown>) {
  const required = (capability.schema.required as string[] | undefined) ?? [];
  return required.filter((field) => input[field] === undefined || input[field] === null);
}

const objectInput = (input: unknown) =>
  input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};

/** Runs one tool call after checking its name, input and the user's approval. */
export async function executeTool(deps: ExecuteDeps, call: ToolCallRequest): Promise<ToolResult> {
  const fail = (message: string) => toolResult(message, true);
  const capability = deps.tools.find((tool) => tool.name === call.name);
  if (!capability) return fail(`There is no tool named ${call.name}.`);
  if (call.invalid)
    return fail(`The arguments were not valid JSON (${call.invalid}). Send them again.`);
  const input = objectInput(call.input);
  const missing = missingFields(capability, input);
  if (missing.length) return fail(`Missing required fields: ${missing.join(', ')}.`);
  if (deps.context.signal.aborted) return fail('Stopped by the user before this step ran.');
  try {
    await capability.ready?.(deps.context);
    if (capability.risk === 'confirm' && deps.confirmRisky) {
      const approved = await deps.confirm(capability, input);
      if (!approved) return fail(DECLINED);
    }
    return toolResult(await capability.run(deps.context, input));
  } catch (problem) {
    const message = problem instanceof Error ? problem.message : String(problem);
    return fail(message || 'The step failed.');
  }
}
