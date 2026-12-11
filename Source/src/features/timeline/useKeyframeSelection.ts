import { useEffect, useRef, useState } from 'react';
import { commandFor, isTextEntry, readBindings } from '../../shortcuts';
import { fpsOf, type Edit, type Project } from '../../types';
import {
  keyframeFrames,
  removeKeyframes,
  replaceRow,
  rowKeys,
  type KeyframeRow,
} from './keyframeEdits';

/** A timeline keyframe diamond chosen by clicking it, in its clip's picture or audio row. */
export type KeyframeSelection = { clipId: string; frame: number; row: KeyframeRow };

/** Diamonds keep the selection; any other press on the page clears it. */
const DIAMOND = '.keyframe-markers [role="button"]';

/**
 * Tracks the clicked keyframe diamond alongside clip selection. While one is
 * chosen, the delete shortcuts remove that keyframe instead of any clips.
 */
export function useKeyframeSelection(project: Project, edit: (op: Edit) => unknown) {
  const [selection, setSelection] = useState<KeyframeSelection | null>(null);
  const latest = useRef({ project, edit, selection });
  latest.current = { project, edit, selection };
  useEffect(() => setSelection(null), [project.id]);
  useEffect(() => {
    if (!selection) return;
    const press = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.(DIAMOND)) setSelection(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return setSelection(null);
      if (e.defaultPrevented || isTextEntry(e.target) || document.querySelector('dialog:modal'))
        return;
      const action = commandFor(readBindings(), e);
      if (action !== 'delete' && action !== 'ripple_delete') return;
      if (deleteSelectedKeyframe(latest.current)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      setSelection(null);
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [selection]);
  return { selectedKeyframe: selection, selectKeyframe: setSelection };
}

/**
 * Removes the chosen keyframe. Returns false when it no longer exists (after an
 * undo, for example), so the key falls through to the usual delete.
 */
function deleteSelectedKeyframe({
  project,
  edit,
  selection,
}: {
  project: Project;
  edit: (op: Edit) => unknown;
  selection: KeyframeSelection | null;
}) {
  if (!selection) return false;
  const track = project.tracks.find((t) => t.clips.some((c) => c.id === selection.clipId));
  const clip = track?.clips.find((c) => c.id === selection.clipId);
  const fps = fpsOf(project.fps);
  const keys = clip?.props.keyframes;
  if (
    !track ||
    !clip ||
    !keys ||
    !keyframeFrames(clip, fps, selection.row).includes(selection.frame)
  )
    return false;
  // A locked track keeps its keyframes, and the key must not delete anything else.
  if (track.locked) return true;
  const { row, frame } = selection;
  const keyframes = replaceRow(keys, row, removeKeyframes(rowKeys(keys, row), frame, fps));
  void edit({ type: 'properties', id: clip.id, props: { ...clip.props, keyframes } });
  return true;
}
