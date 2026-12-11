import { waitForJob } from '../../../services/desktop/assistant';
import type { Snapshot } from '../../../types';
import type { AgentContext } from './types';

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Lets React apply state set by the last step before the next one reads it. */
export async function settle() {
  await pause(0);
  await pause(16);
}

/** Waits for a background job started by a capability, reporting progress in the chat. */
export function job(ctx: AgentContext, id: string, label: string) {
  return waitForJob(id, {
    signal: ctx.signal,
    progress: (value) => ctx.progress(`${label} ${Math.round(value * 100)}%`),
    known: () => ctx.editor().jobs.find((item) => item.id === id),
  });
}

/** Waits until the editor's snapshot passes `test`, for changes a background job makes. */
export async function until(
  ctx: AgentContext,
  test: (snapshot: Snapshot) => boolean,
  limit = 5000,
) {
  const end = Date.now() + limit;
  for (;;) {
    const snapshot = await ctx.snapshot();
    if (test(snapshot) || Date.now() > end) return snapshot;
    await pause(100);
  }
}
