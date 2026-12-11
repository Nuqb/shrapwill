import {
  Plus,
  LockKeyhole,
  Unlock,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Film,
  Type,
  Music2,
  X,
} from 'lucide-react';
import type { Track } from '../../types';
import { useTimeline } from './context';
import { directionalSelection } from './geometry';
import { head, laneHeight, textTrack } from './constants';
import { useTrackEditMotion } from './useTrackEditMotion';
import { TimelineClip } from './Clips';
import { IncomingLibraryClip } from './IncomingLibraryClip';
import { useAgentMarks } from '../assistant/review/AgentMarks';

/** A dot on a track the agent added or changed, while reviewing. */
function TrackMark({ t }: { t: Track }) {
  const change = useAgentMarks().tracks.get(t.id);
  if (!change) return null;
  const text = change.kind === 'added' ? 'Added by the agent' : 'Changed by the agent';
  return <span className="agent-mark" role="img" aria-label={text} title={text} />;
}

/** Outlines where the agent removed clips, while reviewing. */
function RemovedClips({ t }: { t: Track }) {
  const { ppf } = useTimeline();
  const removed = useAgentMarks().removed.get(t.id);
  return removed?.map((clip) => (
    <div
      key={clip.id}
      className="agent-removed-ghost"
      style={{ left: (clip.start ?? 0) * ppf, width: Math.max(3, (clip.duration ?? 0) * ppf) }}
      title={`Removed by the agent: ${clip.name}`}
    >
      <span>{clip.name}</span>
    </div>
  ));
}

function TrackTypeIcon({ t }: { t: Track }) {
  return (
    <span className="track-type">
      {textTrack(t) ? (
        <Type size={13} />
      ) : t.kind === 'video' ? (
        <Film size={13} />
      ) : (
        <Music2 size={13} />
      )}
    </span>
  );
}

function MainTrackBadge({ t }: { t: Track }) {
  const { mainTrack, project } = useTimeline();
  if (t.id !== mainTrack?.id) return null;
  return (
    <span
      className={`main-track-badge ${project.magneticTimeline ? 'magnetic-on' : ''}`}
      title="Main video track"
    >
      MAIN
    </span>
  );
}

export function TrackSelector({ t }: { t: Track }) {
  const { selectedTracks, selectTrack, renamingTrack, setRenamingTrack } = useTimeline();
  if (renamingTrack === t.id) {
    // Same row as the label, so only the name turns editable.
    return (
      <div className="track-name track-selector renaming">
        <TrackTypeIcon t={t} />
        <TrackNameInput t={t} />
        <MainTrackBadge t={t} />
      </div>
    );
  }

  return (
    <button
      className="track-name track-selector"
      title="Click to select · Double-click to rename · Ctrl+click for multiple · Right-click for actions"
      aria-label={`Select track ${t.name}`}
      aria-pressed={selectedTracks.includes(t.id)}
      onDoubleClick={() => setRenamingTrack(t.id)}
      onClick={(e) => selectTrack(t.id, e.ctrlKey || e.metaKey)}
    >
      <TrackTypeIcon t={t} />
      <span>{t.name}</span>
      <MainTrackBadge t={t} />
      <TrackMark t={t} />
    </button>
  );
}

function TrackNameInput({ t }: { t: Track }) {
  const { setRenamingTrack, edit } = useTimeline();
  return (
    <input
      className="track-name-input"
      aria-label="Track name"
      defaultValue={t.name}
      maxLength={120}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => {
        const name = e.currentTarget.value.trim();
        setRenamingTrack(null);
        if (name && name !== t.name) void edit({ type: 'set_track', id: t.id, name });
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') {
          e.currentTarget.value = t.name;
          e.currentTarget.blur();
        } else if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

export function TrackButtons({ t }: { t: Track }) {
  const { edit } = useTimeline();

  return (
    <div className="track-buttons">
      <button
        title={t.locked ? 'Unlock track' : 'Lock track'}
        aria-label={`${t.locked ? 'Unlock' : 'Lock'} ${t.name}`}
        onClick={() => void edit({ type: 'set_track', id: t.id, locked: !t.locked })}
      >
        {t.locked ? <LockKeyhole size={12} /> : <Unlock size={12} />}
      </button>
      {t.kind !== 'audio' && (
        <button
          title={t.visible ? 'Hide track' : 'Show track'}
          onClick={() => void edit({ type: 'set_track', id: t.id, visible: !t.visible })}
        >
          {t.visible ? <Eye size={13} /> : <EyeOff size={13} />}
        </button>
      )}
      <button
        className={t.muted ? 'muted' : ''}
        title={t.muted ? 'Unmute track' : 'Mute track'}
        onClick={() => void edit({ type: 'set_track', id: t.id, muted: !t.muted })}
      >
        {t.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
      </button>
    </div>
  );
}

export function TrackHeader({ t }: { t: Track }) {
  const { heights, setHeights } = useTimeline();
  const height = laneHeight(t, heights);
  const resize = (next: number) =>
    setHeights((previous) => ({ ...previous, [t.id]: Math.max(32, Math.min(320, next)) }));

  return (
    <div className="track-head">
      <TrackSelector t={t} />
      <TrackButtons t={t} />
      <div
        className="track-resize"
        role="separator"
        tabIndex={0}
        aria-label={'Resize ' + t.name}
        aria-valuemin={32}
        aria-valuemax={320}
        aria-valuenow={height}
        title="Drag to resize track"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          e.stopPropagation();
          resize(height + (e.key === 'ArrowDown' ? 4 : -4));
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.dataset.origin = String(e.clientY - height);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            resize(e.clientY - Number(e.currentTarget.dataset.origin));
        }}
      />
    </div>
  );
}

/** The clicked gap on this lane, with a button that deletes it. */
function GapHighlight({ t }: { t: Track }) {
  const { gap, closeGap, ppf } = useTimeline();
  if (gap?.track !== t.id) return null;
  return (
    <div
      className="timeline-gap"
      style={{ left: gap.start * ppf, width: Math.max(2, (gap.end - gap.start) * ppf) }}
    >
      <button
        type="button"
        className="timeline-gap-delete"
        title="Delete gap"
        aria-label={`Delete gap on ${t.name}`}
        onClick={() => closeGap(t, gap)}
      >
        <X size={12} />
      </button>
    </div>
  );
}

export function TrackLane({ t, ti }: { t: Track; ti: number }) {
  const lane = useTrackEditMotion(t);
  const {
    width,
    timelineWidth,
    doubleClickLane,
    tool,
    setHoverFrame,
    ppf,
    scrollX,
    total,
    changeZoom,
    zoom,
    project,
    onSelected,
  } = useTimeline();

  return (
    <div
      ref={lane}
      className="track-lane"
      data-ppf={ppf}
      style={{ width: timelineWidth }}
      data-tool={tool}
      onDoubleClick={(e) => doubleClickLane(e, t)}
      onPointerDownCapture={(e) => {
        if (e.button !== 0 || tool === 'select' || tool === 'razor') return;
        const at = Math.max(
          0,
          Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / ppf),
        );
        if (tool === 'zoom') {
          e.stopPropagation();
          changeZoom(zoom * (e.altKey ? 1 / 1.5 : 1.5), at);
        } else if (!(e.target as Element).closest('[data-clip-id]')) {
          e.stopPropagation();
          onSelected(directionalSelection(project, tool, at));
        }
      }}
      onPointerMove={(e) => {
        if (tool === 'razor')
          setHoverFrame(
            Math.max(
              0,
              Math.round((e.clientX - e.currentTarget.getBoundingClientRect().left) / ppf),
            ),
          );
      }}
      onPointerLeave={() => setHoverFrame(null)}
    >
      <IncomingLibraryClip trackId={t.id} />
      <GapHighlight t={t} />
      <RemovedClips t={t} />
      {t.clips
        .filter(
          (c) =>
            (c.start + c.duration) * ppf > scrollX - head - 200 &&
            c.start * ppf < scrollX + width + 200,
        )
        .map((c) => (
          <TimelineClip key={c.id} c={c} t={t} />
        ))}
      {total === 0 && ti === 0 && (
        <div className="timeline-drop-hint">
          <Plus size={17} /> Drag media here to start editing
        </div>
      )}
    </div>
  );
}

export function TrackRow({ t, ti }: { t: Track; ti: number }) {
  const {
    heights,
    selectedTracks,
    gesture,
    trackPointerDown,
    trackContext,
    scroll,
    ppf,
    addMedia,
    addTitle,
  } = useTimeline();

  return (
    <div
      className={`track-row ${t.kind} ${t.locked ? 'locked' : ''} ${selectedTracks.includes(t.id) ? 'selected-track' : ''} ${gesture?.edge === 'move' && gesture.track === t.id && gesture.sourceTrack !== t.id ? 'drag-target' : ''}`}
      key={t.id}
      style={{ height: laneHeight(t, heights), minHeight: laneHeight(t, heights) }}
      data-compact={laneHeight(t, heights) < 54}
      data-track={t.id}
      data-kind={t.kind}
      data-locked={t.locked}
      onPointerDown={(e) => trackPointerDown(e, t)}
      onContextMenu={(e) => trackContext(e, t)}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = t.locked ? 'none' : 'copy';
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (t.locked) return;
        const rect = scroll.current!.getBoundingClientRect();
        const f = Math.max(
          0,
          Math.round((e.clientX - rect.left + scroll.current!.scrollLeft - head) / ppf),
        );
        const mid = e.dataTransfer.getData('application/cutline-asset');
        const title = e.dataTransfer.getData('application/cutline-title');
        if (mid && t.kind !== 'text') addMedia(mid, t.id, f);
        if (title && t.kind !== 'audio') addTitle(title, f, t.id);
      }}
    >
      <TrackHeader t={t} />
      <TrackLane t={t} ti={ti} />
    </div>
  );
}
