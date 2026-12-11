// AI agent panel fixture: the real loop, tools and panel against a scripted model.
// No network calls, keys, projects or media. Modes: ?mode=run (default), off, error,
// external (an outside AI app editing, with its approval dialog), and review (the agent's
// changes waiting, with the review bar, timeline highlights and inspector change list).
import { mockIPC } from '@tauri-apps/api/mocks';
import type { Channel } from '@tauri-apps/api/core';
import type { Reply, SendRequest, StreamEvent } from '../src/services/desktop/assistant';

const mode = new URLSearchParams(location.search).get('mode') || 'run';
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const speed = Number(new URLSearchParams(location.search).get('speed') || 1);
const usage = { inputTokens: 5200, outputTokens: 180, cachedTokens: 4100 };

const call = (id: string, name: string, input: unknown) =>
  ({ type: 'toolCall', id, name, input }) as const;

/** The scripted model: one reply per step of the request. */
const script: { text: string; calls: ReturnType<typeof call>[] }[] = [
  {
    text: "I'll look at the project first.",
    calls: [call('t1', 'get_project_overview', {})],
  },
  {
    text: '',
    calls: [
      call('t2', 'search_catalog', { kind: 'transitions', query: 'whip' }),
      call('t3', 'get_clip', { id: 'clip-404' }),
    ],
  },
  {
    text: 'There are two clips that could be the intro.',
    calls: [
      call('t4', 'ask_user', {
        question: 'Which clip is the intro?',
        options: ['Beach walk', 'Sunset'],
      }),
    ],
  },
  {
    text: '',
    calls: [call('t5', 'export_video', { path: 'C:\\Users\\me\\Videos\\holiday.mp4' })],
  },
  {
    text: "Here's what I did:\n\n- **Trimmed** the first second of *Beach walk* so it starts on the wave.\n- Found the `Whip left` transition for the cut.\n\nI didn't export, because you declined. Say **export** when you're ready.",
    calls: [],
  },
];

async function respond(request: SendRequest, events: Channel<StreamEvent>): Promise<Reply> {
  if (mode === 'error')
    throw 'Anthropic rejected the API key (401). Check the key in Settings > AI agent.';
  const step = request.messages.filter((m) => m.role === 'assistant').length % script.length;
  const { text, calls } = script[step];
  await pause(700 * speed);
  for (const word of text.split(/(?<= )/)) {
    events.onmessage({ kind: 'text', text: word });
    await pause(35 * speed);
  }
  for (const c of calls) events.onmessage({ kind: 'toolStarted', name: c.name });
  const parts = [...(text ? [{ type: 'text' as const, text }] : []), ...calls];
  return {
    message: { role: 'assistant', parts },
    stop: calls.length ? 'tools' : 'end',
    usage,
  };
}

const settings = {
  enabled: mode !== 'off',
  provider: 'anthropic',
  providers: { anthropic: { model: 'claude-opus-5-5', endpoint: '', keySource: 'saved' } },
  allowFootage: false,
  confirmRisky: true,
  maxSteps: 50,
  effort: 'medium',
};
Object.assign(window, { isTauri: true });
mockIPC(async (command, args) => {
  const input = args as Record<string, unknown>;
  if (command === 'assistant_settings')
    return {
      settings,
      providers: [{ id: 'anthropic', name: 'Anthropic Claude', defaultModel: 'claude-opus-5-5' }],
      keys: {},
      efforts: [],
    };
  if (command === 'assistant_send')
    return respond(input.request as SendRequest, input.events as Channel<StreamEvent>);
  if (command === 'assistant_reference') return { edits: [], properties: [] };
  if (command === 'plugin:event|listen') return 1;
  return null;
});

const { createRoot } = await import('react-dom/client');
const { useEffect, useMemo, useRef, useState } = await import('react');
const { EditorContext } = await import('../src/app/EditorContext');
const { AssistantProvider } = await import('../src/features/assistant/AssistantContext');
const { AssistantPanel } = await import('../src/features/assistant/AssistantPanel');
const { AgentWorkingOverlay } = await import('../src/features/assistant/AgentWorkingOverlay');
const { AgentReviewBar } = await import('../src/features/assistant/review/AgentReviewBar');
const { AgentClipChanges } = await import('../src/features/assistant/review/AgentClipChanges');
const { AgentMarksProvider, AgentMark, clipMarkClass, useAgentMarks } = await import(
  '../src/features/assistant/review/AgentMarks'
);
const { ExternalApproval } = await import('../src/features/assistant/external/ExternalApproval');
const { claimAgent, releaseAgent } = await import('../src/features/assistant/activity');
const { defaults } = await import('../src/types');
await import('../src/style.css');
import type { EditorController } from '../src/app/EditorContext';
import type { Clip, Snapshot } from '../src/types';
import type { DraftReview } from '../src/services/desktop/agentDraft';

const clip = (id: string, name: string, start: number): Clip => ({
  id,
  mediaId: 'm1',
  name,
  start,
  duration: 150,
  sourceIn: 0,
  link: null,
  audioEnabled: true,
  props: { ...defaults },
  title: null,
  transition: null,
});

const snap: Snapshot = {
  project: {
    version: 1,
    magneticTimeline: true,
    id: 'fixture',
    name: 'Holiday',
    width: 1920,
    height: 1080,
    fps: { num: 30, den: 1 },
    assets: [],
    tracks: [
      {
        id: 'v1',
        name: 'Video 1',
        kind: 'video',
        locked: false,
        muted: false,
        visible: true,
        clips: [clip('c1', 'Beach walk', 0), clip('c2', 'Sunset', 150)],
      },
    ],
  },
  path: null,
  dirty: true,
  revision: 1,
  canUndo: false,
  canRedo: false,
  canPaste: false,
  render: null,
} as unknown as Snapshot;

const proposal: DraftReview = {
  snapshot: snap,
  changes: {
    clips: [
      {
        id: 'c1',
        name: 'Beach walk',
        trackId: 'v1',
        kind: 'changed',
        fields: [
          { path: 'props.opacity', previous: 0.8 },
          { path: 'duration', previous: 180 },
        ],
      },
      { id: 'c2', name: 'Sunset', trackId: 'v1', kind: 'added', fields: [] },
      {
        id: 'c3',
        name: 'Old intro',
        trackId: 'v1',
        kind: 'removed',
        fields: [],
        start: 320,
        duration: 90,
      },
    ],
    tracks: [
      { id: 'v1', name: 'Video 1', kind: 'changed', fields: [{ path: 'muted', previous: true }] },
    ],
    mediaAdded: [],
    settings: [],
  },
  skipped: [{ kind: 'clip', id: 'c9', name: 'Title', reason: 'You changed this clip too.' }],
};

/** A strip of timeline clips with the review highlights, for checking their look. */
function ReviewTimeline() {
  const marks = useAgentMarks();
  const ppf = 1.6;
  const clips = snap.project.tracks[0].clips;
  return (
    <div style={{ display: 'grid', gap: 16, width: 760 }}>
      <div className="track-lane" style={{ position: 'relative', height: 64 }}>
        {clips.map((c) => (
          <div
            key={c.id}
            className={`timeline-clip video-clip ${clipMarkClass(marks, c.id)}`}
            style={{ left: c.start * ppf, width: c.duration * ppf }}
          >
            <div className="clip-name">{c.name}</div>
          </div>
        ))}
        {marks.removed.get('v1')?.map((c) => (
          <div
            key={c.id}
            className="agent-removed-ghost"
            style={{ left: (c.start ?? 0) * ppf, width: (c.duration ?? 0) * ppf }}
          >
            <span>{c.name}</span>
          </div>
        ))}
      </div>
      <div className="inspector panel" style={{ padding: 12 }}>
        <AgentClipChanges clipId="c1" />
        <span>
          Opacity <AgentMark field={{ path: 'props.opacity', previous: 0.8 }} />
        </span>
      </div>
    </div>
  );
}

function Fixture() {
  const [open, setOpen] = useState(true);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [settingsOpened, setSettingsOpened] = useState(false);
  const view = useRef({ snap, selected: [], selectedTracks: [], frame: 0, playing: false });
  const editor = useMemo(
    () =>
      ({
        snap,
        ref: view,
        update: () => {},
        runAction: () => {},
        dispatch: { current: () => {} },
        assistantOpen: open,
        reviewing: reviewOpen,
        setAssistantOpen: setOpen,
        agentReview: {
          pending: mode === 'review',
          client: 'Henry',
          count: 4,
          skipped: proposal.skipped,
          review: reviewOpen ? proposal : null,
          open: async () => setReviewOpen(true),
          close: () => setReviewOpen(false),
          accept: async () => setReviewOpen(false),
          discard: async () => setReviewOpen(false),
        },
        setSettingsOpen: setSettingsOpened,
        setSettingsSection: () => {},
      }) as unknown as EditorController,
    [open, reviewOpen],
  );
  const [answer, setAnswer] = useState<boolean>();
  useEffect(() => {
    if (mode !== 'external') return;
    const activity = {
      kind: 'external',
      client: 'Claude',
      stop: () => releaseAgent(activity),
    } as const;
    claimAgent(activity);
    return () => releaseAgent(activity);
  }, []);
  Object.assign(window, { assistantFixture: { reviewOpen, settingsOpened, answer } });
  return (
    <EditorContext.Provider value={editor}>
      <AssistantProvider>
        <div className="app-shell" style={{ height: '100vh' }}>
          <div className="editor-body">
            <div className="editor-stage">
              <AgentMarksProvider changes={reviewOpen ? proposal.changes : undefined}>
                <main
                  className="editor-main"
                  style={{ placeItems: 'center', color: 'var(--muted)' }}
                >
                  {mode === 'review' ? <ReviewTimeline /> : 'Editor (fixture)'}
                </main>
              </AgentMarksProvider>
              <div className="agent-strip">
                <AgentWorkingOverlay />
                <AgentReviewBar />
              </div>
            </div>
            {open && <AssistantPanel />}
          </div>
        </div>
        {mode === 'external' && answer === undefined && (
          <ExternalApproval
            approval={{
              client: 'Claude',
              text: String.raw`Export the video to C:\Users\Sam\Videos\holiday.mp4`,
              answer: setAnswer,
            }}
          />
        )}
      </AssistantProvider>
    </EditorContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<Fixture />);
