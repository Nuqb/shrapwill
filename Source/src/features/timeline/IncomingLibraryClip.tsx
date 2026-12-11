import { useTimeline } from './context';
import { useLibraryDrag } from '../libraryDrag/LibraryDragProvider';

export function IncomingLibraryClip({ trackId }: { trackId: string }) {
  const { ppf, fps, project } = useTimeline();
  const { drag } = useLibraryDrag();
  if (!drag?.target || drag.target.newTrack || drag.target.trackId !== trackId) return null;
  const target = drag.target;
  const clip = target.clipId
    ? project.tracks
        .find((track) => track.id === trackId)
        ?.clips.find((c) => c.id === target.clipId)
    : undefined;
  if (target.clipId && !clip) return null;
  return (
    <div
      className={clip ? 'library-drop-preview clip-effect-target' : 'library-drop-preview'}
      style={{
        left: (clip?.start ?? target.frame) * ppf,
        width: clip
          ? Math.max(3, clip.duration * ppf)
          : Math.max(40, drag.item.duration * fps * ppf),
      }}
    >
      {clip ? `Apply ${drag.item.name} to ${clip.name}` : drag.item.name}
    </div>
  );
}
