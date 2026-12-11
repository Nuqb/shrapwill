import { Link2, Film, Music2, Sparkles } from 'lucide-react';
import { isEffectLayer } from '../preview/effectLayer';
import type { Track, Clip } from '../../types';
import { useTimeline } from './context';
import { Waveform } from './Waveform';
import { ClipFilmstrip } from './ClipFilmstrip';
import { visibleSpan } from './clipArtwork';
import { head, laneHeight } from './constants';
import { EffectRange } from './EffectRange';
import { KeyframeMarkers } from './KeyframeMarkers';
import { trimHandleWidth } from './geometry';
import { useOpenTitleEditor } from '../inspector/title/QuickTitleEditor';
import { transitionPresets } from '../library/presets';
import { clipMarkClass, useAgentMarks } from '../assistant/review/AgentMarks';

/** Waveform strip height under a video clip's filmstrip; matches `.waveform` in timeline.css. */
const VIDEO_WAVEFORM_HEIGHT = 15;
/** Track border (1), clip inset (2 + 2), clip border (1 + 1) and name row (19). */
const CLIP_CHROME = 26;
/** Gap between the keyframe row and the filmstrip's bottom edge. */
const KEYFRAME_INSET = 3;

export function TimelineClip({ c, t }: { c: Clip; t: Track }) {
  const openTitle = useOpenTitleEditor();
  const {
    selected,
    start,
    clipContext,
    onSelected,
    fps,
    ppf,
    tool,
    project,
    movingIds,
    scrollX,
    width: viewport,
    heights,
  } = useTimeline();
  const marks = useAgentMarks();
  const a = project.assets.find((a) => a.id === c.mediaId);
  const dragging = movingIds.has(c.id);
  const left = c.start * ppf,
    w = c.duration * ppf;
  const span = visibleSpan({ left, width: w, scrollX, lane: viewport - head });
  const handle = trimHandleWidth(Math.max(3, w));
  const waveform = a?.hasAudio && t.kind === 'video' ? VIDEO_WAVEFORM_HEIGHT : 0;
  const filmstrip = Math.max(0, laneHeight(t, heights) - CLIP_CHROME - waveform);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${c.name}, ${t.name}`}
      key={c.id}
      data-clip-id={c.id}
      className={`timeline-clip ${c.title ? 'title-clip' : isEffectLayer(c) ? 'effect-clip' : t.kind === 'audio' ? 'audio-clip' : 'video-clip'} ${selected.includes(c.id) ? 'selected' : ''} ${a?.missing ? 'missing' : ''} ${dragging ? 'dragging-clip' : ''} ${clipMarkClass(marks, c.id)}`}
      style={{ left, width: Math.max(3, w) }}
      onPointerDown={(e) => start(e, c, t, 'move')}
      onDoubleClick={(event) => {
        if (
          tool !== 'select' ||
          t.locked ||
          !c.title ||
          (c.title.template && !c.title.template.slots?.length)
        )
          return;
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        event.stopPropagation();
        openTitle?.(c.id, { kind: 'popover', x: event.clientX, y: event.clientY });
      }}
      onContextMenu={(e) => clipContext(e, c)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey)
          onSelected([c.id]);
      }}
    >
      <div className="clip-name">
        {c.link && <Link2 size={10} />}{' '}
        {c.title ? (
          <span className="title-letter">T</span>
        ) : isEffectLayer(c) ? (
          <Sparkles size={10} />
        ) : t.kind === 'audio' ? (
          <Music2 size={10} />
        ) : (
          <Film size={10} />
        )}
        <span>{c.name}</span>
      </div>
      {a && t.kind === 'video' && (
        <ClipFilmstrip asset={a} clip={c} span={span} ppf={ppf} fps={fps} height={filmstrip} />
      )}
      {a && a.hasAudio && <Waveform asset={a} clip={c} span={span} ppf={ppf} fps={fps} />}
      {c.title && <div className="title-preview-text">{c.title.text}</div>}
      {t.kind === 'video' && !isEffectLayer(c) && <EffectRange clip={c} locked={t.locked} />}
      <TransitionIndicator clip={c} width={w} ppf={ppf} />
      {waveform || t.kind === 'audio' ? (
        <>
          <KeyframeMarkers
            clip={c}
            track={t}
            row="picture"
            bottom={VIDEO_WAVEFORM_HEIGHT + KEYFRAME_INSET}
          />
          <KeyframeMarkers clip={c} track={t} row="audio" bottom={VIDEO_WAVEFORM_HEIGHT / 2} />
        </>
      ) : (
        <KeyframeMarkers clip={c} track={t} row="all" bottom={KEYFRAME_INSET} />
      )}
      {tool === 'select' && handle > 0 && (
        <>
          <div
            className="trim-handle left"
            style={{ width: handle }}
            onPointerDown={(e) => start(e, c, t, 'left')}
          />
          <div
            className="trim-handle right"
            style={{ width: handle }}
            onPointerDown={(e) => start(e, c, t, 'right')}
          />
        </>
      )}
    </div>
  );
}

function TransitionIndicator({ clip, width, ppf }: { clip: Clip; width: number; ppf: number }) {
  if (!clip.transition) return null;
  const name =
    transitionPresets.find((preset) => preset.kind === clip.transition!.kind)?.name || 'Transition';
  return (
    <div
      className="transition-indicator"
      style={{ width: Math.min(width, clip.transition.frames * ppf) }}
      title={name}
    />
  );
}
