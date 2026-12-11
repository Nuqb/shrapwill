import { overlayMotion } from '../overlays/motion';
import { linkedClipIds } from '../../timelineGesture';
import { useCallback } from 'react';
import { Replace, Trash2 } from 'lucide-react';
import { ShortcutHint } from '../../ShortcutUI';
import { useTimeline } from './context';
import { timecode } from '../../types';
import { KeyframeMenuItems } from './KeyframeMenu';
import { TrackAudioMenuItem } from './TrackAudioMenu';
import { DetachAudioMenuItem } from './DetachAudioMenu';

export function ContextMenuContent() {
  const {
    contextHost,
    context,
    project,
    edit,
    setContext,
    replaceMedia,
    onExportRange,
    setRenamingTrack,
  } = useTimeline();
  const motionRef = useCallback(
    (node: HTMLDivElement | null) => {
      contextHost.current = node;
      const cleanup = overlayMotion(node);
      return () => {
        contextHost.current = null;
        cleanup?.();
      };
    },
    [contextHost],
  );
  if (!context) return null;

  return (
    <div
      ref={motionRef}
      className={`timeline-context-menu ${context.kind === 'keyframe' ? 'keyframe-context-menu' : ''}`}
      role="menu"
      aria-label={
        context.kind === 'ruler'
          ? 'Timeline range actions'
          : context.kind === 'keyframe'
            ? 'Keyframe actions'
            : context.kind === 'tracks'
              ? 'Track actions'
              : 'Clip actions'
      }
      style={{ left: Math.max(8, context.x), top: Math.max(8, context.y) }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {context.kind === 'ruler' ? (
        <RulerRangeItems frame={context.frame} />
      ) : context.kind === 'keyframe' ? (
        <KeyframeMenuItems clipId={context.clipId} frame={context.frame} row={context.row} />
      ) : (
        <>
          {context.kind === 'tracks' &&
            (['video', 'audio', 'text'] as const).map((kind) => (
              <button
                key={kind}
                role="menuitem"
                onClick={() => {
                  void edit({ type: 'add_track', kind });
                  setContext(null);
                }}
              >
                Add {kind[0].toUpperCase() + kind.slice(1)} Track
              </button>
            ))}
          {context.kind === 'tracks' && (
            <button
              role="menuitem"
              onClick={() => {
                setContext(null);
                setRenamingTrack(context.trackId);
              }}
            >
              Rename track
            </button>
          )}
          {context.kind === 'tracks' && <TrackAudioMenuItem trackIds={context.ids} />}
          <span className="context-heading">
            {context.ids.length} {context.kind === 'tracks' ? 'track' : 'clip'}
            {context.ids.length === 1 ? '' : 's'} selected
          </span>
          {context.kind === 'clips' && onExportRange && (
            <button
              role="menuitem"
              onClick={() => {
                const ids = new Set(context.ids);
                let start = Infinity;
                let end = 0;
                for (const track of project.tracks) {
                  for (const clip of track.clips) {
                    if (!ids.has(clip.id)) continue;
                    start = Math.min(start, clip.start);
                    end = Math.max(end, clip.start + clip.duration);
                  }
                }
                setContext(null);
                if (end > start) onExportRange(start, end);
              }}
            >
              Export selected clip range…
            </button>
          )}
          <button
            role="menuitem"
            disabled={project.tracks.some(
              (t) =>
                t.locked &&
                (context.kind === 'tracks'
                  ? context.ids.includes(t.id)
                  : t.clips.some((c) => linkedClipIds(project, context.ids).includes(c.id))),
            )}
            onClick={() => {
              void edit(
                context.kind === 'tracks'
                  ? { type: 'delete_tracks', ids: context.ids }
                  : { type: 'delete', ids: context.ids, ripple: false },
              );
              setContext(null);
            }}
          >
            <Trash2 size={14} />
            {context.kind === 'tracks' ? 'Delete selected tracks' : 'Delete selected clips'}
            <ShortcutHint action="delete" />
          </button>
          {context.kind === 'clips' && context.ids.length === 1 && (
            <DetachAudioMenuItem clipId={context.ids[0]} />
          )}
          {replaceMedia && context.kind === 'clips' && context.ids.length === 1 && (
            <ReplaceMediaItem
              clipId={context.ids[0]}
              onReplace={(id) => {
                replaceMedia(id);
                setContext(null);
              }}
            />
          )}
          {project.tracks.some(
            (t) => t.locked && context.kind === 'tracks' && context.ids.includes(t.id),
          ) && <p>Unlock selected tracks to delete them.</p>}
        </>
      )}
    </div>
  );
}

function RulerRangeItems({ frame }: { frame: number }) {
  const { project, rangeStart, setRangeStart, setContext, onExportRange, total } = useTimeline();
  return (
    <>
      <span className="context-heading">{timecode(frame, project.fps)}</span>
      <button
        role="menuitem"
        disabled={frame === total}
        onClick={() => {
          setRangeStart(frame);
          setContext(null);
        }}
      >
        Set export start here
      </button>
      <button
        role="menuitem"
        disabled={rangeStart === null || frame <= rangeStart}
        onClick={() => {
          if (rangeStart !== null && frame > rangeStart) onExportRange?.(rangeStart, frame);
          setContext(null);
        }}
      >
        Export from start to here…
      </button>
      {rangeStart !== null && (
        <button
          role="menuitem"
          onClick={() => {
            setRangeStart(null);
            setContext(null);
          }}
        >
          Clear export start
        </button>
      )}
    </>
  );
}

function ReplaceMediaItem({
  clipId,
  onReplace,
}: {
  clipId: string;
  onReplace: (clipId: string) => void;
}) {
  const { project } = useTimeline();
  const track = project.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  const clip = track?.clips.find((c) => c.id === clipId);
  if (!track || !clip?.mediaId || clip.link) return null;
  return (
    <button role="menuitem" disabled={track.locked} onClick={() => onReplace(clipId)}>
      <Replace size={14} />
      Replace media…
    </button>
  );
}
