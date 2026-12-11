// The user's side of the agent's draft: whether changes wait for review, the proposal
// shown while reviewing, and accepting or discarding it.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  acceptDraft,
  countChanges,
  discardDraft,
  draftStatus,
  onDraftStatus,
  reviewDraft,
  type DraftReview,
  type DraftStatus,
} from '../../../services/desktop/agentDraft';
import { desktop, setReviewing } from '../../../services/desktop/client';
import type { EditorState } from '../../../app/state/useEditorState';
import type { EditorSession } from '../../../app/session/useEditorSession';

const idle: DraftStatus = { active: false, client: null, changed: false };
const message = (problem: unknown) =>
  problem instanceof Error ? problem.message : String(problem);

/** The draft's status as the desktop app reports it. */
function useDraftStatus() {
  const [status, setStatus] = useState(idle);
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let stop = () => {};
    void onDraftStatus(setStatus).then((unlisten) => {
      if (active) stop = unlisten;
      else unlisten();
    });
    void draftStatus()
      .then((current) => active && setStatus(current))
      .catch(() => {});
    return () => {
      active = false;
      stop();
    };
  }, []);
  return status;
}

/** Waits this long after the last change before working out the proposal again. */
const SETTLE = 250;

type Show = (next: DraftReview | null) => void;

/** Review mode: the proposal on screen, and switching the editor into and out of it. */
function useReviewMode(setReviewingState: (on: boolean) => void) {
  const [review, setReview] = useState<DraftReview | null>(null);
  const reviewing = useRef(false);
  const show = useCallback<Show>(
    (next) => {
      const on = !!next;
      reviewing.current = on;
      setReviewing(on);
      setReviewingState(on);
      setReview(next);
    },
    [setReviewingState],
  );
  return { review, reviewing, show };
}

/**
 * The latest proposal, kept in step with the draft and the user's edits, so the bar can
 * count changes and conflicts; an open review is refreshed with it.
 */
function useProposal(
  status: DraftStatus,
  revision: number,
  mode: ReturnType<typeof useReviewMode>,
) {
  const [summary, setSummary] = useState<DraftReview | null>(null);
  const { reviewing, show } = mode;
  useEffect(() => {
    if (!status.active || !status.changed) {
      setSummary(null);
      if (reviewing.current) show(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      void reviewDraft()
        .then((next) => {
          if (!current) return;
          setSummary(next);
          if (reviewing.current) show(next);
        })
        .catch(() => {});
    }, SETTLE);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [status, revision, reviewing, show]);
  return summary;
}

const appliedText = (applied: number, skipped: number) =>
  `Applied ${applied} ${applied === 1 ? 'change' : 'changes'}. Undo removes them all.` +
  (skipped ? ` ${skipped} that conflicted with your edits were left out.` : '');

/** Opening and leaving review, and accepting or discarding the changes. */
function useReviewActions(state: EditorState & EditorSession, show: Show) {
  const { notify, update } = state;
  const busy = useRef(false);
  const finish = useCallback(
    async (action: () => Promise<string>) => {
      if (busy.current) return;
      busy.current = true;
      try {
        show(null);
        notify(await action());
      } catch (problem) {
        notify(message(problem));
      } finally {
        busy.current = false;
      }
    },
    [notify, show],
  );
  return {
    open: useCallback(async () => {
      try {
        show(await reviewDraft());
      } catch (problem) {
        notify(message(problem));
      }
    }, [notify, show]),
    close: useCallback(() => show(null), [show]),
    accept: useCallback(
      () =>
        finish(async () => {
          const result = await acceptDraft();
          update(result.snapshot);
          return appliedText(result.applied, result.skipped.length);
        }),
      [finish, update],
    ),
    discard: useCallback(
      () =>
        finish(async () => {
          await discardDraft();
          return 'Discarded the changes.';
        }),
      [finish],
    ),
  };
}

export function useAgentReview(state: EditorState & EditorSession) {
  const status = useDraftStatus();
  const mode = useReviewMode(state.setReviewingState);
  const summary = useProposal(status, state.snap.revision, mode);
  const actions = useReviewActions(state, mode.show);
  return {
    pending: status.active && status.changed,
    client: status.client ?? 'Henry',
    count: summary ? countChanges(summary.changes) : 0,
    skipped: summary?.skipped ?? [],
    review: mode.review,
    ...actions,
  };
}
export type AgentReview = ReturnType<typeof useAgentReview>;
