import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor } from '../../app/EditorContext';
import { startPointerSession } from './pointerSession';
import { videoEffectEdit } from '../../app/actions/videoEffects';
import { snapDropFrame } from '../timeline/geometry';
import { fpsOf } from '../../types';

import type { DropTarget, LibraryDrag, LibraryItem } from './types';

export function useLibraryDragSession() {
  const {
    p,
    addMedia,
    addContentMedia,
    addTitle,
    addSticker,
    insertTemplate,
    addEffectLayer,
    edit,
    frame,
    snapping,
    presetTuning,
  } = useEditor();
  const latest = useRef({ p, frame, snapping });
  latest.current = { p, frame, snapping };
  const [drag, setDrag] = useState<LibraryDrag | null>(null);
  const cleanup = useRef<() => void>(() => {});
  const suppressClick = useRef(false);
  useEffect(() => () => cleanup.current(), [p.id]);
  function dropEffect(item: LibraryItem, target: DropTarget) {
    const track = latest.current.p.tracks.find((t) => t.id === target.trackId);
    if (!track || track.locked || track.kind !== 'video') return;
    if (!target.clipId) {
      if (item.id) void addEffectLayer({ kind: item.id, name: item.name }, track.id, target.frame);
      return;
    }
    const clip = track.clips.find((c) => c.id === target.clipId);
    if (!clip || !(clip.mediaId || clip.title)) return;
    if (item.effect) {
      void edit(videoEffectEdit(clip, item.effect, presetTuning.effectStrength));
    } else {
      void edit({
        type: 'properties',
        id: clip.id,
        props: {
          ...clip.props,
          originalFilter: item.id,
          filterStrength: presetTuning.filterStrength,
        },
      });
    }
  }
  function start(event: React.PointerEvent, item: LibraryItem) {
    if (event.button !== 0) return;
    cleanup.current();
    suppressClick.current = false;
    cleanup.current = startPointerSession({
      event,
      item,
      update: setDrag,
      resolve: (target) => {
        const { p: project, frame: playhead, snapping: snap } = latest.current;
        if (target.clipId || !snap) return target;
        const length = Math.round(item.duration * fpsOf(project.fps));
        const view = { playhead, ppf: target.ppf };
        return { ...target, frame: snapDropFrame(project, target.frame, length, view) };
      },
      moved: () => {
        suppressClick.current = true;
      },
      drop: (target) => {
        if (item.type === 'media') void addMedia(item.id, target.trackId, target.frame);
        else if (item.type === 'sticker') void addSticker(item.id, target.trackId, target.frame);
        else if (item.type === 'template') void insertTemplate(item.id, target.frame);
        else if (item.type === 'effect') dropEffect(item, target);
        else if (item.content) void addContentMedia(item.content, target.trackId, target.frame);
        else void addTitle(item.id, target.frame, target.trackId);
      },
    });
  }
  function captureClick(event: React.MouseEvent) {
    if (!suppressClick.current) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick.current = false;
  }
  // Library cards keep these handlers; stable identities let the cards skip re-rendering
  // while the editor re-renders during playback.
  const handlers = useRef({ start, captureClick });
  handlers.current = { start, captureClick };
  const stable = useMemo(
    () => ({
      start: (event: React.PointerEvent, item: LibraryItem) => handlers.current.start(event, item),
      captureClick: (event: React.MouseEvent) => handlers.current.captureClick(event),
    }),
    [],
  );
  return useMemo(() => ({ drag, ...stable }), [drag, stable]);
}
