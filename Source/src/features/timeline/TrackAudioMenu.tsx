import { AudioLines } from 'lucide-react';
import { trackAudioClips } from '../audio/settings';
import { useTimeline } from './context';

/** Track context-menu entry that opens the Normalize audio dialog. */
export function TrackAudioMenuItem({ trackIds }: { trackIds: string[] }) {
  const { project, setContext, setNormalizing } = useTimeline();
  const locked = project.tracks.some((t) => t.locked && trackIds.includes(t.id));
  const empty = trackAudioClips(project, trackIds).length === 0;
  return (
    <button
      role="menuitem"
      disabled={locked || empty}
      title={
        locked
          ? 'Unlock the selected tracks to normalize their audio.'
          : empty
            ? 'No clips with audio on the selected tracks.'
            : undefined
      }
      onClick={() => {
        setContext(null);
        setNormalizing(trackIds);
      }}
    >
      <AudioLines size={14} />
      Normalize audio…
    </button>
  );
}
