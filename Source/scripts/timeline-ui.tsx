import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Timeline from '../src/Timeline';
import Preview from '../src/Preview';
import Inspector from '../src/Inspector';
import { EditorContext, type EditorController } from '../src/app/EditorContext';
import { LibraryDragProvider } from '../src/features/libraryDrag/LibraryDragProvider';
import { VideoEffectPresets } from '../src/features/library/VideoEffectPresets';
import { LibraryActionsProvider } from '../src/features/library/LibraryActionsContext';
import {
  defaults,
  emptySnapshot,
  type Clip,
  type RenderPlan,
  type Edit,
  type Properties,
} from '../src/types';
import {
  PreviewMediaContext,
  type PreviewMediaAccess,
} from '../src/features/preview/previewMediaAccess';
import photo from '../src/features/library/art/assets/garden-portrait.jpg';
import '../src/style.css';
import { useEditorKeyboard } from '../src/app/lifecycle/useEditorKeyboard';
import type { LifecycleContext } from '../src/app/lifecycle/types';
import { defaultBindings } from '../src/shortcuts';

const initial = emptySnapshot().project;
const clip: Clip = {
  id: 'photo',
  name: 'Photo',
  mediaId: 'garden',
  start: 0,
  duration: 900,
  sourceIn: 0,
  audioEnabled: false,
  link: null,
  title: null,
  transition: null,
  props: { ...defaults },
};
initial.assets = [
  {
    id: 'garden',
    path: photo,
    name: 'Garden',
    kind: 'image',
    duration: 0,
    width: 1280,
    height: 720,
    hasAudio: false,
    previewPath: null,
    thumbnailPath: null,
    waveform: [],
    missing: false,
  },
];
initial.tracks[0].clips = [
  clip,
  { ...clip, id: 'second', name: 'Second photo', start: 900, duration: 1800 },
];
const filtered = { ...clip, duration: 2700, props: { ...defaults, sepia: 1 } };
const fixtureOptions = new URLSearchParams(location.search);
const playerFixture = fixtureOptions.has('player');
const transformFixture = playerFixture || fixtureOptions.has('transform');
const plan: RenderPlan = {
  width: 1280,
  height: 720,
  duration: 2700,
  fps: initial.fps,
  clips: [
    {
      clip: filtered,
      trackId: 'v1',
      kind: 'video',
      source: photo,
      width: 1280,
      height: 720,
      audible: false,
      previewReady: true,
    },
  ],
};
function Fixture() {
  const [p, setProject] = useState(initial);
  const [draft, setDraft] = useState<Properties | null>(null);
  const media = useRef<PreviewMediaAccess | null>(null);
  const [frame, setFrame] = useState(0),
    [selected, setSelected] = useState<string[]>([]);
  const [selectedTracks, setSelectedTracks] = useState<string[]>([]);
  const [playerClipId, setPlayerClipId] = useState<string>();
  const [snap, setSnap] = useState(true);
  const [tool, setTool] = useState<'select' | 'razor'>('select');
  const [playing, setPlaying] = useState(false);
  const controls = useRef(null);
  const dispatched = useRef<string[]>([]);
  const keyboardState = useRef({ bindings: defaultBindings(), launcher: false });
  const dispatch = useRef((action: string) => {
    dispatched.current.push(action);
  });
  useEditorKeyboard({ keyboardState, dispatch } as unknown as LifecycleContext);
  const edit = async (operation: Edit) => {
    if (operation.type === 'set_track' && typeof operation.name === 'string') {
      const name = operation.name;
      setProject({
        ...p,
        tracks: p.tracks.map((track) => (track.id === operation.id ? { ...track, name } : track)),
      });
    }
    if (operation.type === 'properties')
      setProject({
        ...p,
        tracks: p.tracks.map((track) => ({
          ...track,
          clips: track.clips.map((c) =>
            c.id === operation.id ? { ...c, props: operation.props } : c,
          ),
        })),
      });
    if (operation.type === 'trim' && operation.edge === 'right')
      setProject({
        ...p,
        tracks: p.tracks.map((track) => ({
          ...track,
          clips: track.clips.map((c) =>
            c.id === operation.id ? { ...c, duration: (operation.frame as number) - c.start } : c,
          ),
        })),
      });
    if (operation.type === 'move') {
      const ids = operation.ids as string[];
      const delta = operation.delta as number;
      setProject({
        ...p,
        tracks: p.tracks.map((track) => ({
          ...track,
          clips: track.clips.map((c) =>
            ids.includes(c.id) ? { ...c, start: c.start + delta } : c,
          ),
        })),
      });
    }
    if (operation.type === 'set_auto_ripple') setProject({ ...p, autoRipple: operation.enabled });
    if (operation.type === 'add_track')
      setProject({
        ...p,
        tracks: [
          ...p.tracks,
          {
            id: `track-${p.tracks.length}`,
            name: 'Added track',
            kind: operation.kind,
            locked: false,
            muted: false,
            visible: true,
            clips: [],
          },
        ],
      });
  };
  const source = {
    kind: 'preset' as const,
    presetKind: 'filter' as const,
    name: 'Sepia',
    presetKey: 'sepia',
    requestId: 'comparison',
    plan,
    frame: 0,
    playing: false,
  };
  const inspected = playerFixture
    ? (p.tracks.flatMap((t) => t.clips).find((item) => selected.includes(item.id)) ?? null)
    : p.tracks[0].clips[0];
  const trackClips = playerFixture
    ? p.tracks
        .slice()
        .reverse()
        .flatMap((t) => t.clips.map((clip) => ({ clip, trackId: t.id })))
    : [{ clip: p.tracks[0].clips[0], trackId: 'v1' }];
  const previewPlan = transformFixture
    ? {
        ...plan,
        clips: trackClips.map(({ clip, trackId }) => ({
          ...plan.clips[0],
          trackId,
          source:
            clip.title?.imagePath ||
            (playerFixture && p.assets.find((a) => a.id === clip.mediaId)?.path) ||
            plan.clips[0].source,
          clip: draft && clip.id === inspected?.id ? { ...clip, props: draft } : clip,
        })),
      }
    : plan;
  window.timelineFixture = {
    replaceProject: setProject,
    frame: () => frame,
    seek: setFrame,
    project: () => p,
    decoded: (id: string) => !!media.current?.image(id),
    frameReady: (id: string, path: string, time: number) => !!media.current?.frame(id, path, time),
    dispatched: () => dispatched.current,
  };
  const editor = {
    p,
    source,
    edit,
    frame,
    snapping: snap,
    search: fixtureOptions.get('search') ?? 'Camera Shake',
    tab: 'Effects',
    addMedia: () => {},
    addTitle: () => {},
    presetTuning: { filterStrength: 1, effectStrength: 0.65 },
    updatePresetTuning: () => {},
  } as unknown as EditorController;
  return (
    <EditorContext.Provider value={editor}>
      <LibraryDragProvider>
        {fixtureOptions.has('effect-drop') && (
          <div
            style={{
              position: 'fixed',
              top: 12,
              left: 12,
              width: 470,
              height: 220,
              overflow: 'hidden',
              zIndex: 100,
            }}
          >
            <LibraryActionsProvider>
              <VideoEffectPresets />
            </LibraryActionsProvider>
          </div>
        )}
        <PreviewMediaContext.Provider value={media}>
          <main
            className="app-shell"
            style={{
              display: 'grid',
              gridTemplateRows: '60% 40%',
              gridTemplateColumns: transformFixture ? 'minmax(0, 1fr) 378px' : undefined,
            }}
          >
            <Preview
              plan={previewPlan}
              selectedClipId={transformFixture ? inspected?.id : undefined}
              interaction={
                playerFixture
                  ? {
                      project: p,
                      playerClipId,
                      select: (id) => {
                        setPlayerClipId(id);
                        setSelected(id ? [id] : []);
                      },
                      draft: setDraft,
                      commit: (id, props) => edit({ type: 'properties', id, props }),
                    }
                  : undefined
              }
              frame={transformFixture ? frame : 0}
              onFrame={transformFixture ? setFrame : () => {}}
              playing={transformFixture && playing}
              onPlaying={setPlaying}
              fps={initial.fps}
              quality={360}
              onQuality={() => {}}
              source={transformFixture ? null : source}
              onClearSource={() => {}}
              onNeedMedia={() => {}}
            />
            {transformFixture && inspected && (
              <Inspector
                project={p}
                clip={inspected}
                kind={fixtureOptions.has('photo') ? 'image' : 'video'}
                frame={frame}
                onSeek={setFrame}
                locked={
                  !!p.tracks.find((t) => t.clips.some((item) => item.id === inspected.id))?.locked
                }
                onDraft={setDraft}
                edit={edit}
              />
            )}
            <Timeline
              project={p}
              frame={frame}
              onFrame={setFrame}
              selected={selected}
              onSelected={(ids) => {
                setPlayerClipId(undefined);
                setSelected(ids);
              }}
              selectedTracks={selectedTracks}
              onSelectedTracks={setSelectedTracks}
              tool={tool}
              onToolChange={setTool}
              snap={snap}
              onSnapChange={setSnap}
              controls={controls}
              edit={edit}
              onMagneticChange={() => setProject({ ...p, magneticTimeline: !p.magneticTimeline })}
              addMedia={() => {}}
              addTitle={() => {}}
              split={() => {}}
              remove={() => {}}
              detach={() => {}}
            />
          </main>
        </PreviewMediaContext.Provider>
      </LibraryDragProvider>
    </EditorContext.Provider>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
