import { Plus } from 'lucide-react';
import { useTimeline } from './context';
import { useLibraryDrag } from '../libraryDrag/LibraryDragProvider';

/**
 * While a drop will add new tracks (e.g. a template), a placeholder row above the
 * existing tracks shows the track to come and where the dropped item will start.
 * The row is a drop lane itself, so moving onto it keeps the same target.
 */
export function NewTrackPreview() {
  const { ppf, fps, timelineWidth } = useTimeline();
  const { drag } = useLibraryDrag();
  if (!drag?.target?.newTrack) return null;
  return (
    <div
      className="track-row video new-track-preview"
      data-track=""
      data-kind="video"
      data-locked="false"
    >
      <div className="track-head">
        <div className="track-name">
          <span className="track-type">
            <Plus size={13} />
          </span>
          <span>New track</span>
        </div>
      </div>
      <div className="track-lane" data-ppf={ppf} style={{ width: timelineWidth }}>
        <div
          className="library-drop-preview"
          style={{
            left: drag.target.frame * ppf,
            width: Math.max(40, drag.item.duration * fps * ppf),
          }}
        >
          {drag.item.name}
        </div>
      </div>
    </div>
  );
}
