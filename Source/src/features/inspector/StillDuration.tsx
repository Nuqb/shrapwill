import { useEffect, useState } from 'react';
import type { Clip, Edit, FrameRate } from '../../types';
import { fpsOf, timecode } from '../../types';
import { NumberField } from '../fields/NumberField';

/** Longest length offered for a photo, in seconds. */
const maxSeconds = 3600;

/**
 * A photo has no playback speed, so its Speed tab sets how long it stays on
 * screen. Leaving the box commits one trim of the clip's end.
 */
export function StillDuration({
  clip,
  fps,
  disabled,
  edit,
}: {
  clip: Clip;
  fps: FrameRate;
  disabled: boolean;
  edit: (op: Edit) => Promise<unknown>;
}) {
  const rate = fpsOf(fps);
  const [seconds, setSeconds] = useState(clip.duration / rate);
  useEffect(() => setSeconds(clip.duration / rate), [clip.duration, rate]);
  const frames = Math.max(1, Math.round(seconds * rate));
  const commit = () => {
    if (frames === clip.duration) return;
    void edit({ type: 'trim', id: clip.id, edge: 'right', frame: clip.start + frames });
  };
  return (
    <div className="speed-inspector inspector-surface">
      <label className="inspector-labeled-field">
        <span>Duration</span>
        <div className="speed-duration">
          <NumberField
            aria-label="Photo duration (seconds)"
            min={1 / rate}
            max={maxSeconds}
            step={0.1}
            value={Number(seconds.toFixed(3))}
            disabled={disabled}
            onValue={setSeconds}
            onBlur={commit}
          />
          <span>{timecode(frames, fps)}</span>
        </div>
      </label>
    </div>
  );
}
