// Who is driving the editor: the built-in chat, an outside AI app, or nobody. Only one
// may work at a time, since they share the one draft the user reviews.
import { useSyncExternalStore } from 'react';

export type Activity =
  | { kind: 'chat'; stop: () => void }
  | { kind: 'external'; client: string; stop: () => void };

let current: Activity | null = null;
const listeners = new Set<() => void>();

function set(activity: Activity | null) {
  current = activity;
  for (const listener of listeners) listener();
}

export const agentActivity = () => current;

/** Claims the editor for one caller; false when another caller is working. */
export function claimAgent(activity: Activity) {
  if (current) return false;
  set(activity);
  return true;
}

export function releaseAgent(activity: Activity) {
  if (current === activity) set(null);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAgentActivity() {
  return useSyncExternalStore(subscribe, agentActivity);
}
