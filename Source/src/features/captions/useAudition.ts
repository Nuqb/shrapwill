import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor } from '../../app/EditorContext';

/** Plays one stretch of the timeline, such as a voice sample, then stops. */
export function useAudition() {
  const { frame, playing, seekTimeline, setPlaying } = useEditor();
  const [stopAt, setStopAt] = useState<number>();
  const auditioning = useRef(false);
  useEffect(() => {
    if (stopAt !== undefined && (!playing || frame >= stopAt)) {
      setPlaying(false);
      setStopAt(undefined);
      auditioning.current = false;
    }
  }, [frame, playing, stopAt, setPlaying]);
  // Leaving the panel stops a sample, but not playback the user started.
  useEffect(
    () => () => {
      if (auditioning.current) setPlaying(false);
    },
    [setPlaying],
  );
  return useCallback(
    (start: number, end: number) => {
      if (start >= end) return;
      seekTimeline(start);
      setStopAt(end);
      auditioning.current = true;
      setPlaying(true);
    },
    [seekTimeline, setPlaying],
  );
}
