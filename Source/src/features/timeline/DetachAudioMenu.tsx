import { Link2 } from 'lucide-react';
import { ShortcutHint } from '../../ShortcutUI';
import { useTimeline } from './context';

/** Clip context-menu entry that moves a video clip's sound onto its own audio track. */
export function DetachAudioMenuItem({ clipId }: { clipId: string }) {
  const { project, edit, setContext } = useTimeline();
  const track = project.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  const clip = track?.clips.find((c) => c.id === clipId);
  if (!track || !clip || track.kind !== 'video' || clip.title || !clip.audioEnabled) return null;
  return (
    <button
      role="menuitem"
      disabled={track.locked}
      title={track.locked ? 'Unlock the track to detach its audio.' : undefined}
      onClick={() => {
        void edit({ type: 'detach_audio', id: clipId });
        setContext(null);
      }}
    >
      <Link2 size={14} />
      Detach audio
      <ShortcutHint action="detach_audio" />
    </button>
  );
}
