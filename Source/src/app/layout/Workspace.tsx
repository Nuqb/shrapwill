import { flushSync } from 'react-dom';
import { useEffect, useRef } from 'react';
import { desktop } from '../../bridge';
import { LibraryDragProvider } from '../../features/libraryDrag/LibraryDragProvider';
import { watchPackPrograms } from '../../features/preview/ported/packSync';
import { loadContentPack } from '../../services/desktop/contentPack';
import { isRenderedSource } from '../../types';
import { useMediaSource } from '../session/useMediaSource';
import Preview from '../../Preview';
import Timeline from '../../Timeline';
import { TextTrackInspector } from '../../features/captions/TextTrackInspector';
import Inspector from '../../Inspector';
import { useEditor } from '../EditorContext';
import { MediaLibrary } from '../../features/library/Library';
import { PanelDivider } from './PanelDivider';
import { usePanelBounds } from './usePanelBounds';
import { fitPanels } from './panelSizing';
import { AssistantProvider } from '../../features/assistant/AssistantContext';
import { AssistantPanel } from '../../features/assistant/AssistantPanel';
import { AgentWorkingOverlay } from '../../features/assistant/AgentWorkingOverlay';
import { AgentReviewBar } from '../../features/assistant/review/AgentReviewBar';
import { AgentClipChanges } from '../../features/assistant/review/AgentClipChanges';
import { AgentMarksProvider, ClipMarksProvider } from '../../features/assistant/review/AgentMarks';
import { TitleEditorProvider } from '../../features/inspector/title/QuickTitleEditor';
import {
  PreviewMediaContext,
  type PreviewMediaAccess,
} from '../../features/preview/previewMediaAccess';
export function EditorPreview() {
  const {
    render,
    frame,
    playbackFrame,
    timelineSeek,
    playing,
    playbackPlaying,
    p,
    quality,
    changeQuality,
    source: rawSource,
    setSource,
    ensureMedia,
    selectedClip,
    playerClipId,
    selectClips,
    setDraft,
    edit,
  } = useEditor();
  const source = useMediaSource(rawSource, p.assets);
  const renderedSource = isRenderedSource(source) ? source : null;
  return (
    <Preview
      selectedClipId={selectedClip?.id}
      interaction={{
        project: p,
        playerClipId: playerClipId === selectedClip?.id ? playerClipId : undefined,
        select: (id) => selectClips(id ? [id] : [], 'player'),
        draft: setDraft,
        commit: (id, props) => edit({ type: 'properties', id, props }),
      }}
      plan={renderedSource ? renderedSource.plan : render}
      frame={renderedSource ? renderedSource.frame : frame}
      onFrame={playbackFrame}
      timelineSeek={renderedSource ? undefined : timelineSeek}
      playing={renderedSource ? renderedSource.playing : playing}
      onPlaying={playbackPlaying}
      fps={p.fps}
      quality={quality}
      onQuality={(q) => void changeQuality(q)}
      source={source}
      onClearSource={() => setSource(null)}
      onNeedMedia={ensureMedia}
    />
  );
}
export function EditorInspector() {
  const {
    p,
    selectedClip,
    selectedTrack,
    edit,
    setDraft,
    setTitleDraft,
    setSource,
    frame,
    seek,
    setPlaying,
    reviewing,
  } = useEditor();
  return (
    <ClipMarksProvider clipId={selectedClip?.id}>
      <Inspector
        frame={frame}
        onSeek={seek}
        onPlayTitle={(start) => {
          flushSync(() => seek(start));
          setPlaying(true);
        }}
        project={p}
        clip={selectedClip}
        locked={!!selectedTrack?.locked || reviewing}
        kind={selectedTrack?.kind}
        edit={edit}
        onDraft={reviewing ? () => {} : setDraft}
        onTitleDraft={reviewing ? undefined : setTitleDraft}
        onShowTimeline={() => setSource(null)}
        notice={reviewing ? <AgentClipChanges clipId={selectedClip?.id} /> : undefined}
      />
    </ClipMarksProvider>
  );
}
export function EditorTimeline() {
  const {
    runAction,
    timelineControls,
    tool,
    setTool,
    snapping,
    setSnapping,
    p,
    frame,
    seekTimeline,
    selected,
    timelineSelectClips: selectClips,
    selectedTracks,
    timelineSelectTracks: selectTracks,
    edit,
    addMedia,
    addTitle,
    split,
    remove,
    detach,
    replaceClipMedia,
    setExportRange,
    setDraft,
    setTab,
    setTitleSection,
  } = useEditor();
  return (
    <Timeline
      onExportRange={(start, end) => {
        runAction('export_video');
        setExportRange([start, end]);
      }}
      onMagneticChange={() => runAction('magnetic_timeline')}
      controls={timelineControls}
      tool={tool}
      onToolChange={setTool}
      snap={snapping}
      onSnapChange={setSnapping}
      project={p}
      frame={frame}
      onFrame={seekTimeline}
      selected={selected}
      onSelected={selectClips}
      selectedTracks={selectedTracks}
      onSelectedTracks={selectTracks}
      edit={edit}
      addMedia={(id, track, start) => void addMedia(id, track, start)}
      addTitle={(style, start, track) => void addTitle(style, start, track)}
      onAutoCaptions={() => {
        setTab('Titles');
        setTitleSection('captions');
      }}
      split={split}
      remove={remove}
      detach={detach}
      replaceMedia={(id) => void replaceClipMedia(id)}
      onDraft={setDraft}
    />
  );
}
export function WorkspacePanels() {
  const { layout, selectedClip, inspectedTextTrack } = useEditor();
  const size = usePanelBounds();
  const inspector = !!(selectedClip || inspectedTextTrack);
  const bounds = { ...size, inspector };
  const fitted = fitPanels(layout, bounds);
  return (
    <div
      className="workspace"
      ref={size.ref}
      style={{
        gridTemplateColumns: `${fitted.left}px 6px minmax(0,1fr)${inspector ? ` 6px ${fitted.right}px` : ''}`,
      }}
    >
      <MediaLibrary />
      <PanelDivider side="left" bounds={bounds} />
      <EditorPreview />
      {inspector && (
        <>
          <PanelDivider side="right" bounds={bounds} />
          {inspectedTextTrack ? (
            <TextTrackInspector key={inspectedTextTrack.id} track={inspectedTextTrack} />
          ) : (
            <EditorInspector />
          )}
        </>
      )}
    </div>
  );
}
export function EditorWorkspace() {
  const { layout } = useEditor();
  const size = usePanelBounds();
  const bounds = { ...size, inspector: false };
  const fitted = fitPanels(layout, bounds);
  return (
    <main
      ref={size.ref}
      className="editor-main"
      style={{ gridTemplateRows: `minmax(200px,1fr) 6px ${fitted.bottom}px` }}
    >
      <WorkspacePanels />
      <PanelDivider side="bottom" bounds={bounds} />
      <EditorTimeline />
    </main>
  );
}

/** The editing panels, with the AI agent chat docked at the right when it is open. */
function EditorBody() {
  const { assistantOpen, agentReview } = useEditor();
  return (
    <AgentMarksProvider changes={agentReview.review?.changes}>
      <div className="editor-body">
        <div className="editor-stage">
          <EditorWorkspace />
          <div className="agent-strip">
            <AgentWorkingOverlay />
            <AgentReviewBar />
          </div>
        </div>
        {assistantOpen && <AssistantPanel />}
      </div>
    </AgentMarksProvider>
  );
}

export default function Workspace() {
  const media = useRef<PreviewMediaAccess | null>(null);
  useEffect(() => {
    if (!desktop) return;
    const unsubscribe = watchPackPrograms();
    // Parsing the pack manifests takes a few hundred milliseconds, so the eager load waits
    // until the editor is idle; panels that need the pack sooner request it themselves.
    const idle = requestIdleCallback(() => void loadContentPack(), { timeout: 3000 });
    return () => {
      cancelIdleCallback(idle);
      unsubscribe();
    };
  }, []);
  return (
    <LibraryDragProvider>
      <PreviewMediaContext.Provider value={media}>
        <AssistantProvider>
          <TitleEditorProvider>
            <EditorBody />
          </TitleEditorProvider>
        </AssistantProvider>
      </PreviewMediaContext.Provider>
    </LibraryDragProvider>
  );
}
