import { keyedPropertyInfo } from '../keyframes/properties';
import { useState } from 'react';
import type { Clip, Track } from '../../types';
import { useTimeline } from './context';
import {
  keyframeFrames,
  moveKeyframes,
  replaceRow,
  rowKeys,
  type KeyframeRow,
} from './keyframeEdits';
import { keyframeDiamondLeft, nearestTarget, snapTargets } from './geometry';
import { keyframeMenuPosition } from './KeyframeMenu';

/** Pixels a pointer must travel before a press on a diamond becomes a drag. */
const DRAG_THRESHOLD = 3;

type Drag = { from: number; to: number };

/**
 * Diamonds at each keyframe time, merged across properties. Pressing one selects
 * that keyframe and its clip, so the inspector shows the clip's properties, and
 * moves the playhead to it; dragging retimes it, and right-clicking opens
 * keyframe actions. A row draws and edits only its own keys, so a video clip
 * with sound shows volume keys in its waveform strip apart from the picture's.
 */
export function KeyframeMarkers({
  clip,
  track,
  row,
  bottom,
}: {
  clip: Clip;
  track: Track;
  row: KeyframeRow;
  bottom: number;
}) {
  const {
    fps,
    ppf,
    markerSize,
    keyframeVisibility,
    frame,
    selected,
    onSelected,
    edit,
    onFrame,
    setContext,
    selectedKeyframe,
    selectKeyframe,
    project,
    snap,
  } = useTimeline();
  const [drag, setDrag] = useState<Drag | null>(null);
  if (keyframeVisibility === 'selected' && !selected.includes(clip.id)) return null;
  const frames = keyframeFrames(clip, fps, row);
  if (!frames.length) return null;
  const current = selected.includes(clip.id) ? frame - clip.start : null;
  const chosen =
    selectedKeyframe?.clipId === clip.id && selectedKeyframe.row === row
      ? selectedKeyframe.frame
      : null;

  /** Opens the clip in the inspector without disturbing a selection it already leads. */
  function selectClip() {
    if (selected.length !== 1 || selected[0] !== clip.id) onSelected([clip.id]);
  }

  /** With snapping on, a dragged key lands on the playhead, a clip edge or another key nearby. */
  function snapper(from: number) {
    if (!snap) return (to: number) => to;
    const own = clip.start + from;
    const targets = [frame, ...snapTargets(project)].filter((f) => f !== own);
    return (to: number) => nearestTarget(targets, clip.start + to, ppf) - clip.start;
  }

  function press(e: React.PointerEvent, from: number) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    selectClip();
    trackKeyframeDrag(e.clientX, {
      from,
      length: clip.duration,
      ppf,
      snap: snapper(from),
      locked: track.locked,
      onDrag: (to) => setDrag({ from, to }),
      onDrop: (to) => {
        setDrag(null);
        selectKeyframe({ clipId: clip.id, frame: to, row });
        onFrame(clip.start + to);
        if (to === from) return;
        const all = clip.props.keyframes!;
        const keyframes = replaceRow(all, row, moveKeyframes(rowKeys(all, row), from, to, fps));
        void edit({ type: 'properties', id: clip.id, props: { ...clip.props, keyframes } });
      },
    });
  }

  function openMenu(e: React.MouseEvent, at: number) {
    e.preventDefault();
    e.stopPropagation();
    selectClip();
    selectKeyframe({ clipId: clip.id, frame: at, row });
    onFrame(clip.start + at);
    setContext({ kind: 'keyframe', clipId: clip.id, frame: at, row, ...keyframeMenuPosition(e) });
  }

  return (
    <div
      className={`keyframe-markers ${row}`}
      style={
        {
          bottom,
          '--marker-color': row === 'audio' ? keyedPropertyInfo.gainDb.color : undefined,
        } as React.CSSProperties
      }
    >
      {frames.map((f) => {
        const at = drag?.from === f ? drag.to : f;
        return (
          <span
            key={f}
            role="button"
            aria-label={`${row === 'audio' ? 'Volume keyframe' : 'Keyframe'} at frame ${f}`}
            aria-pressed={chosen === at}
            title="Click to select this keyframe, drag to move it, press Delete to remove it, right-click for options"
            className={`${current === at || chosen === at ? 'current' : ''} ${drag?.from === f ? 'dragging' : ''}`}
            style={{
              left: keyframeDiamondLeft(at, ppf, Math.max(1, clip.duration * ppf - 2), markerSize),
            }}
            onPointerDown={(e) => press(e, f)}
            onContextMenu={(e) => openMenu(e, f)}
          />
        );
      })}
    </div>
  );
}

type KeyframeDrag = {
  /** Clip-local frame of the pressed diamond. */
  from: number;
  /** Clip length in frames; keys stay inside the clip. */
  length: number;
  ppf: number;
  /** Maps a dragged clip-local frame onto a nearby snap target. */
  snap: (to: number) => number;
  /** Locked tracks allow selecting a keyframe but not moving it. */
  locked: boolean;
  onDrag: (to: number) => void;
  /** Called once on release with the final frame (`from` for a plain click). */
  onDrop: (to: number) => void;
};

/** Follows the pointer from a diamond press until release. */
function trackKeyframeDrag(origin: number, drag: KeyframeDrag) {
  let to = drag.from;
  let moved = false;
  const move = (ev: PointerEvent) => {
    if (drag.locked) return;
    moved ||= Math.abs(ev.clientX - origin) >= DRAG_THRESHOLD;
    if (!moved) return;
    const offset = Math.round((ev.clientX - origin) / drag.ppf);
    to = Math.max(0, Math.min(drag.length, drag.snap(drag.from + offset)));
    drag.onDrag(to);
  };
  const up = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    drag.onDrop(to);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}
