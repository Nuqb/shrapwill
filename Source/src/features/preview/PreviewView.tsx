import { useEditor } from '../../app/EditorContext';
import { AudioControls } from './AudioControls';
import { isRenderedSource } from '../../types';
import { ToolButton } from '../../ShortcutUI';
import { Film, Volume2, Maximize2, SkipBack, SkipForward, Play, Pause } from 'lucide-react';
import { fpsOf, timecode } from '../../types';
import { usePreview } from './context';
import { sourceHeading } from './sourceHeading';
import { PresetPreviewControls } from './PresetPreviewControls';
import { FilterComparison } from './FilterComparison';
import { MotionPathOverlay } from './MotionPathOverlay';
import { PlayerSelection } from './PlayerSelection';
import { PlaybackSpeed } from './PlaybackSpeed';
import { useContext, useRef, type MouseEvent } from 'react';
import { PreviewMediaContext } from './previewMediaAccess';
import { selectionLayers, hitLayer, layerBox, type SelectionLayer } from './selectionGeometry';
import { InlineTitleEditor } from './InlineTitleEditor';
import { useOpenTitleEditor } from '../inspector/title/QuickTitleEditor';

function SourcePreviewActions() {
  const { source, onClearSource } = usePreview();
  const { addPreviewedContent } = useEditor();
  return (
    <div className="source-preview-actions">
      {source?.kind === 'media' && source.library && (
        <button className="text-button" onClick={() => void addPreviewedContent()}>
          Add to timeline
        </button>
      )}
      <button className="text-button" onClick={onClearSource}>
        Back to timeline
      </button>
    </div>
  );
}
export function PreviewHeading() {
  const { source, quality, onQuality } = usePreview();

  return (
    <div className="panel-heading">
      <span>{sourceHeading(source)}</span>
      {source?.kind === 'preset' ? (
        <PresetPreviewControls />
      ) : source ? (
        <SourcePreviewActions />
      ) : (
        <select
          aria-label="Preview quality"
          value={quality}
          onChange={(e) => onQuality(+e.target.value)}
        >
          <option value={360}>360p · Draft</option>
          <option value={720}>720p · Preview</option>
          <option value={1080}>1080p · Full</option>
        </select>
      )}
    </div>
  );
}

/** Audio sources have no picture; show the library cover, or a speaker, with the name. */
function AudioSourceArt() {
  const { source } = usePreview();
  if (source?.kind !== 'media' || source.mediaKind !== 'audio') return null;
  return (
    <div className="viewer-empty audio-source-art">
      {source.library?.art ? (
        <img className="audio-source-cover" src={source.library.art} alt="" draggable={false} />
      ) : (
        <Volume2 size={32} />
      )}
      <strong>{source.name}</strong>
      <span>Audio preview</span>
    </div>
  );
}

export function PreviewViewer() {
  const { canvas, container, source, plan, error, audioStatus, frame, fps, interaction } =
    usePreview();
  const media = useContext(PreviewMediaContext);
  const openTitle = useOpenTitleEditor();
  const pressed = useRef<SelectionLayer | undefined>(undefined);
  const firstClick = useRef<SelectionLayer | undefined>(undefined);
  function titleAt(event: MouseEvent<HTMLDivElement>) {
    if (source || !plan || !interaction || error) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const scale = Math.min(rect.width / plan.width, rect.height / plan.height);
    if (!scale) return;
    const point = {
      x: (event.clientX - rect.left - rect.width / 2) / scale,
      y: (event.clientY - rect.top - rect.height / 2) / scale,
    };
    const layers = selectionLayers({
      plan,
      frame,
      fps: fpsOf(fps),
      image: (id) => media?.current?.image(id),
    });
    const layer = hitLayer(layers, point, plan);
    return layer?.rc.clip.title ? layer : undefined;
  }

  return (
    <div
      className="viewer"
      onPointerDownCapture={(event) => {
        if (event.button === 0) pressed.current = titleAt(event);
      }}
      onClickCapture={(event) => {
        // The first selection can open the inspector and resize the picture under the pointer.
        if (event.detail === 1) firstClick.current = pressed.current;
      }}
      onDoubleClick={(event) => {
        const layer = firstClick.current;
        if (!source && layer && plan && openTitle) {
          const id = layer.rc.clip.id;
          const track = interaction?.project.tracks.find((t) => t.clips.some((c) => c.id === id));
          const title = track?.clips.find((c) => c.id === id)?.title;
          if (title && !track?.locked && (!title.template || title.template.slots?.length))
            openTitle(id, {
              kind: 'inline',
              x: event.clientX,
              y: event.clientY,
              box: layerBox(layer, plan),
            });
          return;
        }
        fullScreen(container.current);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas ref={canvas} width={1280} height={720} data-testid="preview-canvas" />
      <MotionPathOverlay />
      <PlayerSelection />
      <InlineTitleEditor />
      <FilterComparison />
      <AudioSourceArt />
      {isRenderedSource(source) && !plan && (
        <div className="viewer-empty" role="status">
          Preparing preview…
        </div>
      )}
      {!source && (!plan || plan.duration === 0) && (
        <div className="viewer-empty">
          <div className="viewer-icon">
            <Film size={32} strokeWidth={1} />
          </div>
          <strong>Your story starts here</strong>
          <span>Add media to the timeline to begin.</span>
        </div>
      )}
      {audioStatus && (
        <div className="audio-preparation" role="status">
          {audioStatus}
        </div>
      )}
      {error && <div className="viewer-empty error-text">{error}</div>}
    </div>
  );
}

export function PreviewStatus() {
  const { source, frame, fps, plan } = usePreview();

  return (
    <div className="player-status">
      <span>
        {source
          ? `${source.name}${isRenderedSource(source) ? ` · ${timecode(frame, fps)}` : ''}`
          : timecode(frame, fps)}
      </span>
      <span className="subtle">
        {plan ? `${plan.width} × ${plan.height}` : '1920 × 1080'} <span className="dot">·</span>{' '}
        {fpsOf(fps).toFixed(2).replace('.00', '')} fps
      </span>
    </div>
  );
}

export function PlaybackButtons() {
  const { seek, frame, playing, plan, togglePlayback } = usePreview();

  return (
    <div className="transport-center">
      <ToolButton action="previous_frame" onClick={() => seek(frame - 1)}>
        <SkipBack size={17} />
      </ToolButton>
      <ToolButton
        action="play_pause"
        className="play-button"
        onClick={togglePlayback}
        disabled={!plan?.duration}
      >
        {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
      </ToolButton>
      <ToolButton action="next_frame" onClick={() => seek(frame + 1)}>
        <SkipForward size={17} />
      </ToolButton>
    </div>
  );
}

export function PreviewTransport() {
  const { container, fullscreen } = usePreview();

  return (
    <div className="transport">
      <AudioControls />
      <PlaybackButtons />
      <div className="transport-side right">
        <PlaybackSpeed />
        <button
          title={fullscreen ? 'Exit full-screen preview' : 'Full-screen preview'}
          onClick={() => fullScreen(container.current)}
        >
          <Maximize2 size={15} />
        </button>
      </div>
    </div>
  );
}

export function PreviewView() {
  const { container } = usePreview();
  return (
    <section ref={container} className="preview-panel panel">
      <PreviewHeading />
      <PreviewViewer />
      <SourcePosition />
      <PreviewStatus />
      <PreviewTransport />
    </section>
  );
}

function fullScreen(element: HTMLElement | null) {
  if (!element) return;
  const request = document.fullscreenElement
    ? document.exitFullscreen()
    : element.requestFullscreen();
  void request.catch(() => {});
}
function SourcePosition() {
  const { source, frame, plan, seek, rangeKeyDown } = usePreview();
  if (!source || !plan) return null;
  return (
    <input
      onKeyDown={rangeKeyDown}
      className="source-position"
      aria-label="Source position"
      type="range"
      min={0}
      max={Math.max(0, plan.duration - 1)}
      value={frame}
      onChange={(e) => seek(+e.target.value)}
    />
  );
}
