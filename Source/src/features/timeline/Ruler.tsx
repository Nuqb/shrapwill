import type { CSSProperties } from 'react';
import { timecode } from '../../types';
import { useTimeline } from './context';
import { head } from './constants';

export function TimelineRuler({ playheadStyle }: { playheadStyle: CSSProperties }) {
  const {
    seek,
    frame,
    project,
    lastTick,
    firstTick,
    interval,
    pps,
    ppf,
    total,
    setContext,
    rangeStart,
    onExportRange,
  } = useTimeline();

  return (
    <div
      className="ruler"
      tabIndex={-1}
      onPointerDown={seek}
      title="Right-click to mark an export range"
      onContextMenu={(event) => {
        if (!onExportRange || !total) return;
        event.preventDefault();
        const x = event.clientX - event.currentTarget.getBoundingClientRect().left - head;
        setContext({
          kind: 'ruler',
          frame: Math.max(0, Math.min(total, Math.round(x / ppf))),
          x: Math.min(event.clientX, innerWidth - 265),
          y: Math.min(event.clientY, innerHeight - 155),
        });
      }}
    >
      {rangeStart !== null && (
        <span className="export-range-start" style={{ left: head + rangeStart * ppf }}>
          In
        </span>
      )}
      <div className="ruler-corner">
        <span>{timecode(frame, project.fps)}</span>
      </div>
      <button
        className="playhead-handle"
        aria-label="Timeline playhead"
        title="Drag playhead"
        style={playheadStyle}
        onPointerDown={(e) => {
          e.stopPropagation();
          seek(e);
        }}
      />
      {Array.from({ length: lastTick - firstTick + 1 }, (_, i) => {
        const sec = (i + firstTick) * interval;
        return (
          <div className="ruler-tick" key={sec} style={{ left: head + sec * pps }}>
            <span>
              {Math.floor(sec / 60)
                .toString()
                .padStart(2, '0')}
              :{(sec % 60).toString().padStart(2, '0')}
            </span>
          </div>
        );
      })}
    </div>
  );
}
