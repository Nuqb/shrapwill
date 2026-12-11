import { Fragment, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Scissors } from 'lucide-react';
import { useTimeline } from './context';
import { head, rowHeight, rulerHeight } from './constants';
import { useLibraryDrag } from '../libraryDrag/LibraryDragProvider';
import { TrackRow } from './Tracks';
import { NewTrackPreview } from './NewTrackPreview';
import { TimelineToolbar } from './Toolbar';
import { TimelineRuler } from './Ruler';
import { TimelineFooter } from './Footer';
import { ContextMenuContent } from './ContextMenu';
import { NormalizeAudioDialog } from './NormalizeAudioDialog';
import { KeyframeLanes } from './keyframeLanes/KeyframeLanes';
import { ReversePlacement } from './keyframeLanes/ReversePlacement';

export function TimelineView() {
  const {
    tool,
    scroll,
    scrollX,
    setScrollX,
    wheelZoom,
    timelineWidth,
    totalHeight,
    visibleTracks,
    hoverFrame,
    ppf,
    frame,
    context,
    contentPointerDown,
    marquee,
    keyframeRows,
    keyframeView,
    markerSize,
    normalizing,
    gesture,
  } = useTimeline();
  const { drag } = useLibraryDrag();
  // The placeholder row shown while a drop will add a track.
  const height = totalHeight + (drag?.target?.newTrack ? rowHeight : 0);
  const playheadX = frame * ppf;
  const laneOffset = playheadX - scrollX;
  // Both markers are centered on the frame. Clip their left halves at the track headers.
  const playheadStyle: CSSProperties = {
    left: head + playheadX,
    visibility: laneOffset < 0 ? 'hidden' : 'visible',
    clipPath: `inset(0 0 0 max(0px, calc(50% - ${laneOffset}px)))`,
  };

  return (
    <section className={`timeline panel ${tool === 'razor' ? 'razor-mode' : ''}`}>
      <TimelineToolbar />
      <div
        className="timeline-scroll"
        ref={scroll}
        onScroll={(e) => setScrollX(e.currentTarget.scrollLeft)}
        onWheel={wheelZoom}
        onDragOver={(e) => e.preventDefault()}
      >
        <div
          className="timeline-content"
          style={
            {
              width: timelineWidth + head,
              minHeight: height,
              '--keyframe-size': markerSize + 'px',
            } as CSSProperties
          }
          onPointerDown={contentPointerDown}
        >
          <TimelineRuler playheadStyle={playheadStyle} />
          <NewTrackPreview />
          {visibleTracks.map((t, ti) => (
            <Fragment key={t.id}>
              <TrackRow t={t} ti={ti} />
              {keyframeRows
                .filter((rows) => rows.track.id === t.id)
                .map((rows) => (
                  <KeyframeLanes key="keyframes" rows={rows} view={keyframeView} />
                ))}
            </Fragment>
          ))}
          {tool === 'razor' && hoverFrame !== null && (
            <div
              className="razor-guide"
              style={{ left: head + hoverFrame * ppf, height: height - 30 }}
            >
              <Scissors size={13} />
            </div>
          )}
          {gesture?.snapGuide != null && (
            <div
              className="snap-guide"
              aria-hidden="true"
              style={{
                left: head + gesture.snapGuide * ppf,
                top: rulerHeight,
                height: height - rulerHeight,
              }}
            />
          )}
          <ReversePlacement />
          {marquee && <div className="timeline-marquee" aria-hidden="true" style={marquee} />}
          <div className="playhead" aria-hidden="true" style={{ ...playheadStyle, height }} />
        </div>
      </div>
      <TimelineFooter />
      {context && createPortal(<ContextMenuContent />, document.body)}
      {normalizing && createPortal(<NormalizeAudioDialog trackIds={normalizing} />, document.body)}
    </section>
  );
}
