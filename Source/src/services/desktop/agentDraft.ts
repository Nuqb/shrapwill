// The AI agent's draft: a copy of the project the agent edits while the user keeps
// editing, reviewed and accepted (or discarded) by the user.
import { ask } from '@tauri-apps/plugin-dialog';
import type { Snapshot } from '../../types';
import { call, desktop, draftState, events } from './client';

/** One of the agent's changes that was not applied, and why. */
export type DraftSkip = {
  kind: 'clip' | 'track' | 'media' | 'setting';
  id: string;
  name: string;
  reason: string;
};
export type ChangeKind = 'added' | 'removed' | 'changed';
/** A changed field by path (`props.opacity`, `start`), with the user's value before. */
export type FieldChange = { path: string; previous: unknown };
export type ClipChange = {
  id: string;
  name: string;
  trackId: string;
  kind: ChangeKind;
  fields: FieldChange[];
  /** Where a removed clip was. */
  start?: number;
  duration?: number;
};
export type TrackChange = { id: string; name: string; kind: ChangeKind; fields: FieldChange[] };
export type DraftChanges = {
  clips: ClipChange[];
  tracks: TrackChange[];
  mediaAdded: string[];
  settings: FieldChange[];
};
/** What accepting would do now: the merged project to display, and the change lists. */
export type DraftReview = { snapshot: Snapshot; changes: DraftChanges; skipped: DraftSkip[] };
export type DraftStatus = { active: boolean; client: string | null; changed: boolean };

/** Starts or continues the agent's draft; returns changes dropped while catching up. */
export async function beginDraft(client: string) {
  const result = await call<{ snapshot: Snapshot; skipped: DraftSkip[] }>('agent_draft_begin', {
    client,
  });
  draftState.full(result.snapshot);
  return result;
}
export const draftStatus = () => call<DraftStatus>('agent_draft_status');
export const reviewDraft = () => call<DraftReview | null>('agent_draft_review');
/** What the user last did with the agent's changes, told to the agent once. */
export type DraftOutcome =
  | { kind: 'accepted'; applied: number; skipped: DraftSkip[] }
  | { kind: 'discarded' };
let outcome: DraftOutcome | undefined;
/** The window event sent when the user accepts or discards the agent's changes. */
export const draftFinished = 'agent-draft-finished';
function finished(next: DraftOutcome) {
  outcome = next;
  window.dispatchEvent(new CustomEvent<DraftOutcome>(draftFinished, { detail: next }));
}
export function takeDraftOutcome() {
  const last = outcome;
  outcome = undefined;
  return last;
}

/** Applies the agent's changes to the user's project as one undo step. */
export async function acceptDraft() {
  const result = await call<{ applied: number; skipped: DraftSkip[]; snapshot: Snapshot }>(
    'agent_draft_accept',
  );
  draftState.clear();
  finished({ kind: 'accepted', applied: result.applied, skipped: result.skipped });
  return result;
}
export async function discardDraft() {
  await call<void>('agent_draft_discard');
  draftState.clear();
  finished({ kind: 'discarded' });
}
/** Before leaving the project: true when no agent changes wait, or the user lets them go. */
export async function confirmLeavingDraft() {
  if (!desktop) return true;
  const status = await draftStatus().catch(() => undefined);
  if (!status?.active || !status.changed) return true;
  const who = status.client ?? 'Henry';
  return ask(`${who}'s changes have not been reviewed. Leaving this project discards them.`, {
    title: `Discard ${who}'s changes?`,
    kind: 'warning',
    okLabel: 'Discard and leave',
    cancelLabel: 'Stay',
  });
}

/** Calls `listener` whenever the draft starts, changes, or ends. */
export function onDraftStatus(listener: (status: DraftStatus) => void) {
  return events<DraftStatus>('agent-draft-status', ({ payload }) => listener(payload));
}

export const countChanges = (changes: DraftChanges) =>
  changes.clips.length +
  changes.tracks.length +
  changes.mediaAdded.length +
  changes.settings.length;
