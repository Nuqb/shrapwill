import { useEffect, useRef, useState } from 'react';
import { useEditor } from '../../app/EditorContext';
import {
  applyCaptions,
  cancelCaptions,
  discardCaptions,
  fetchCaptions,
  startCaptions,
  getTitleLibrary,
  captionConflicts,
  type CaptionCue,
  type CaptionPlacement,
} from '../../services/desktop/captions';
import { textTrack } from '../timeline/constants';
import { captionCues } from './captionCues';
import { speakersOf } from './speakerTracks';

type Generation = Awaited<ReturnType<typeof startCaptions>> & { placement: CaptionPlacement };

/**
 * A finished draft waiting for an answer: which track each speaker goes to, or what to do
 * about the `count` captions that would overlap ones already on their track.
 */
type Pending = { generation: Generation; cues: CaptionCue[] } & (
  | { ask: 'tracks' }
  | { ask: 'existing'; count: number }
);

function dispose(generation: Generation) {
  void discardCaptions(generation.token).catch(() => {});
  void cancelCaptions(generation.job).catch(() => {});
}

/** Runs one caption generation at a time and adds the result to the timeline. */
export function useCaptionDraft() {
  const { jobs, update, notify, snap } = useEditor();
  const session = snap.sessionId ?? snap.project.id;
  const shownSession = useRef(session);
  const active = useRef<Generation | null>(null);
  /** Counts generations that left voices to name, so speaker prompts reload. */
  const [heard, setHeard] = useState(0);
  const identify = useRef(false);
  const lifecycle = useRef(0);
  const [request, setRequest] = useState<Generation>();
  const callbacks = useRef({ update, notify });
  callbacks.current = { update, notify };
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>();
  const tracks = snap.project.tracks.filter((track) => !track.locked && textTrack(track));
  const textTracks = useRef(tracks);
  textTracks.current = tracks;
  const job = jobs.find((event) => event.id === request?.job);
  const jobStatus = job?.status;
  useEffect(
    () => () => {
      lifecycle.current += 1;
      if (active.current) dispose(active.current);
    },
    [],
  );
  // Opening another project stops a generation started for the previous one.
  useEffect(() => {
    if (shownSession.current === session) return;
    shownSession.current = session;
    lifecycle.current += 1;
    if (active.current) dispose(active.current);
    active.current = null;
    setRequest(undefined);
    setPending(undefined);
    setError('');
    setBusy(false);
  }, [session]);
  /** Stops showing the generation once its captions are added, refused or declined. */
  function finish(generation: Generation) {
    void discardCaptions(generation.token).catch(() => {});
    active.current = null;
    setRequest(undefined);
    setPending(undefined);
    setBusy(false);
  }
  async function add(generation: Generation, cues: CaptionCue[], existing?: 'replace' | 'keep') {
    try {
      const placement = { ...generation.placement, existing };
      const snapshot = await applyCaptions(generation.token, cues, placement);
      if (active.current !== generation) return;
      callbacks.current.update(snapshot);
      callbacks.current.notify('Captions added to the timeline.');
      if (identify.current) setHeard((count) => count + 1);
    } catch (problem) {
      if (active.current === generation) setError(String(problem));
    } finally {
      if (active.current === generation) finish(generation);
    }
  }
  /** Reports a failure before anything was added. */
  function fail(generation: Generation, problem: unknown) {
    if (active.current !== generation) return;
    setError(String(problem));
    finish(generation);
  }
  /** Adds the captions, first asking what to do when captions are already in their place. */
  async function place(generation: Generation, cues: CaptionCue[]) {
    try {
      const count = await captionConflicts(cues, generation.placement);
      if (active.current !== generation) return;
      if (!count) return await add(generation, cues);
      setBusy(false);
      setPending({ ask: 'existing', generation, cues, count });
    } catch (problem) {
      fail(generation, problem);
    }
  }
  /** Takes the finished draft; with a track for each speaker, asks which track each gets. */
  async function complete(generation: Generation) {
    try {
      const [draft, library] = await Promise.all([
        fetchCaptions(generation.token),
        getTitleLibrary(),
      ]);
      if (active.current !== generation) return;
      if (!draft.lines.length) throw Error('No speech found.');
      const cues = captionCues(draft, generation.token, library.defaultStyle);
      if (generation.placement.bySpeaker && textTracks.current.length) {
        setPending({ ask: 'tracks', generation, cues });
        return;
      }
      setBusy(true);
      await place(generation, cues);
    } catch (problem) {
      fail(generation, problem);
    }
  }
  const completion = useRef(complete);
  completion.current = complete;
  useEffect(() => {
    if (request && jobStatus === 'complete') void completion.current(request);
  }, [request, jobStatus]);

  async function generate(
    selection: string[],
    identifySpeakers: boolean,
    speakerCount: number | null = null,
    placement: CaptionPlacement = {},
  ) {
    if (busy) return;
    identify.current = identifySpeakers;
    if (active.current) dispose(active.current);
    active.current = null;
    setRequest(undefined);
    setError('');
    setBusy(true);
    const version = lifecycle.current;
    try {
      const generation = {
        ...(await startCaptions(selection, identifySpeakers, speakerCount)),
        placement,
      };
      if (lifecycle.current !== version) {
        dispose(generation);
        return;
      }
      active.current = generation;
      setRequest(generation);
    } catch (problem) {
      if (lifecycle.current === version) setError(String(problem));
    } finally {
      if (lifecycle.current === version) setBusy(false);
    }
  }

  function clear() {
    if (!request) return;
    dispose(request);
    active.current = null;
    setRequest(undefined);
    setPending(undefined);
    setError('');
  }
  function cancel() {
    clear();
    setError('Caption generation cancelled.');
  }
  function decline() {
    clear();
    setError('The captions were not added.');
  }
  /** Answers which track each speaker's captions go to; `null` adds nothing. */
  function chooseTracks(speakerTracks: Record<string, string> | null) {
    if (pending?.ask !== 'tracks') return;
    if (!speakerTracks) return decline();
    const { generation, cues } = pending;
    generation.placement = { ...generation.placement, speakerTracks };
    setPending(undefined);
    setBusy(true);
    void place(generation, cues);
  }
  /** Answers the question about captions already in place; `null` adds nothing. */
  function resolve(existing: 'replace' | 'keep' | null) {
    if (pending?.ask !== 'existing') return;
    if (!existing) return decline();
    setPending(undefined);
    setBusy(true);
    void add(pending.generation, pending.cues, existing);
  }

  return {
    generate,
    cancel,
    clear,
    speakerTracks: pending?.ask === 'tracks' && {
      speakers: speakersOf(pending.cues),
      tracks,
      choose: chooseTracks,
    },
    conflict: pending?.ask === 'existing' && {
      count: pending.count,
      total: pending.cues.length,
      resolve,
    },
    busy,
    heard,
    running: Boolean(
      request && !error && (!jobStatus || jobStatus === 'running' || jobStatus === 'complete'),
    ),
    progress: job?.progress ?? 0,
    error:
      error ||
      (jobStatus === 'failed' ? job?.message || 'Caption generation failed.' : '') ||
      (jobStatus === 'cancelled' ? 'Caption generation cancelled.' : ''),
  };
}
