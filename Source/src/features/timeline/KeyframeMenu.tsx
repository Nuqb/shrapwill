import { SlidersHorizontal, Trash2 } from 'lucide-react';
import { curveOf, curvePath } from '../preview/easing';
import { keyframeStore } from '../keyframes/keyframeStore';
import type { Keyframe, Keyframes } from '../../types';
import { useTimeline } from './context';
import {
  keyframeEase,
  keyframeFocusAt,
  removeKeyframes,
  replaceRow,
  rowKeys,
  setKeyframeEase,
  type KeyframeRow,
} from './keyframeEdits';

const eases: { value: NonNullable<Keyframe['ease']>; label: string }[] = [
  { value: '', label: 'Linear' },
  { value: 'easeIn', label: 'Ease in' },
  { value: 'easeOut', label: 'Ease out' },
  { value: 'ease', label: 'Ease in and out' },
  { value: 'hold', label: 'Hold' },
];

/** Room the compact keyframe menu needs, including the locked-track note. */
const MENU_WIDTH = 190;
const MENU_HEIGHT = 140;

/** Where to open the keyframe menu for a right-click so it stays fully on screen. */
export function keyframeMenuPosition(e: { clientX: number; clientY: number }) {
  return {
    x: Math.min(e.clientX, innerWidth - MENU_WIDTH),
    y: Math.min(e.clientY, innerHeight - MENU_HEIGHT),
  };
}

function CurveIcon({ ease }: { ease: Keyframe['ease'] }) {
  return (
    <svg viewBox="0 0 22 16" aria-hidden="true">
      <path d={curvePath(curveOf({ ease }), 22, 16, 3, 16)} />
    </svg>
  );
}

/**
 * Quick actions for the keyframe diamond that was right-clicked on a timeline
 * clip. Navigation, the full curve gallery and reverse placement live in the
 * Keyframes panel, which "Open in Keyframes panel" brings forward on this key.
 */
export function KeyframeMenuItems({
  clipId,
  frame,
  row,
}: {
  clipId: string;
  frame: number;
  row: KeyframeRow;
}) {
  const { project, edit, setContext, onFrame, onSelected, fps } = useTimeline();
  const track = project.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  const clip = track?.clips.find((c) => c.id === clipId);
  const all = clip?.props.keyframes;
  if (!track || !clip || !all) return null;
  // Only the right-clicked row's keys: a volume key leaves the picture's keys alone.
  const keys = rowKeys(all, row);
  const ease = keyframeEase(keys, frame, fps);
  const focus = keyframeFocusAt(keys, frame, fps);
  const write = (changed: Keyframes | undefined) => {
    const keyframes = replaceRow(all, row, changed);
    void edit({ type: 'properties', id: clip.id, props: { ...clip.props, keyframes } });
    setContext(null);
  };
  const openInPanel = () => {
    if (!focus) return;
    onSelected([clip.id]);
    onFrame(clip.start + frame);
    keyframeStore.focus({ clipId: clip.id, ...focus }, true);
    setContext(null);
  };
  return (
    <>
      <div className="keyframe-curve-row" role="group" aria-label="Curve to next keyframe">
        {eases.map((option) => (
          <button
            key={option.value}
            role="menuitemradio"
            aria-checked={ease === option.value}
            aria-label={option.label}
            title={`${option.label} to next keyframe`}
            disabled={track.locked}
            onClick={() => write(setKeyframeEase(keys, frame, fps, option.value))}
          >
            <CurveIcon ease={option.value} />
          </button>
        ))}
      </div>
      <button role="menuitem" disabled={!focus} onClick={openInPanel}>
        <SlidersHorizontal size={13} />
        Open in Keyframes panel
      </button>
      <button
        role="menuitem"
        disabled={track.locked}
        onClick={() => write(removeKeyframes(keys, frame, fps))}
      >
        <Trash2 size={13} />
        Delete keyframe
      </button>
      {track.locked && <p>Unlock this track to edit its keyframes.</p>}
    </>
  );
}
