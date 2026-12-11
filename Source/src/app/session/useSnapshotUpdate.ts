import { useCallback, useRef } from 'react';
import { fpsOf, type Snapshot } from '../../types';
import type { EditorState } from '../state/useEditorState';
export function useSnapshotUpdate(ctx: EditorState) {
  const lastSequence = useRef(-1);
  const previousFps = useRef(fpsOf(ctx.snap.project.fps));
  const {
    setSnap,
    setSelected,
    setPlayerClipId,
    setFrame,
    setPlaying,
    setSource,
    setSelectedTracks,
    projectId,
    revision,
  } = ctx;
  const update = useCallback((s: Snapshot) => {
    if (s.sequence !== undefined) {
      if (s.sequence <= lastSequence.current) return;
      lastSequence.current = s.sequence;
    }
    if (s.revision < revision.current) return;
    const fps = fpsOf(s.project.fps);
    const ratio = fps / previousFps.current;
    previousFps.current = fps;
    if (projectId.current !== s.project.id) {
      projectId.current = s.project.id;
      setSelectedTracks([]);
      setFrame(0);
      setPlaying(false);
      setSelected([]);
      setPlayerClipId(undefined);
      setSource(null);
    } else if (ratio !== 1) {
      setFrame((frame) => Math.round(frame * ratio));
      setPlaying(false);
    }
    revision.current = s.revision;
    setSnap(s);
    setPlayerClipId((id) =>
      id && s.project.tracks.some((track) => track.clips.some((clip) => clip.id === id))
        ? id
        : undefined,
    );
    setSelectedTracks((ids) => ids.filter((id) => s.project.tracks.some((t) => t.id === id)));
    setSelected((ids) =>
      ids.filter((id) => s.project.tracks.some((t) => t.clips.some((c) => c.id === id))),
    );
  }, []);
  return { update };
}
