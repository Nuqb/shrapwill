import { Diamond, Play, Pause } from 'lucide-react';
import { useState } from 'react';
import type { PuppetPin } from './rig';

export interface PoseClock {
  frame: number;
  fps: number;
  duration: number;
  seek: (frame: number) => void;
}
type Props = {
  clock: PoseClock;
  pin?: PuppetPin;
  auto: boolean;
  toggle: () => void;
  playing: boolean;
  play: () => void;
  remove: () => void;
};
export function PoseTimeline({ clock, pin, auto, toggle, playing, play, remove }: Props) {
  const { frame, fps, duration, seek } = clock;
  const [entry, setEntry] = useState<string | null>(null);
  function submit() {
    if (entry !== null && entry.trim() !== '' && Number.isFinite(Number(entry)))
      seek(Math.min(duration - 1, Math.max(0, Math.round(Number(entry) * fps))));
    setEntry(null);
  }
  const keys = pin?.keys ?? [];
  const atKey = keys.some((k) => Math.round(k.time * fps) === frame);
  return (
    <div className="puppet-pose-time">
      <div className="puppet-actions">
        <button
          type="button"
          onClick={play}
          disabled={!pin}
          aria-label={playing ? 'Pause poses' : 'Play poses'}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <label className="puppet-seconds">
          <input
            aria-label="Pose time in seconds"
            type="number"
            min="0"
            step="any"
            value={entry ?? (frame / fps).toFixed(2)}
            onChange={(e) => setEntry(e.target.value)}
            onBlur={submit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />{' '}
          s
        </label>
        <button type="button" aria-pressed={auto} onClick={toggle}>
          <Diamond size={12} /> Auto key
        </button>
        {atKey && (
          <button type="button" onClick={remove}>
            Delete key
          </button>
        )}
      </div>
      <div className="puppet-time-track">
        <input
          type="range"
          min={0}
          max={Math.max(0, duration - 1)}
          step={1}
          value={frame}
          aria-label="Puppet playhead"
          onChange={(e) => seek(Number(e.target.value))}
        />
        {keys
          .filter((k) => k.time * fps < duration)
          .map((k) => (
            <button
              type="button"
              key={k.time}
              className="puppet-key-mark"
              style={{ left: (100 * k.time * fps) / Math.max(1, duration - 1) + '%' }}
              title={`${pin!.label} at ${k.time.toFixed(2)} s`}
              aria-label={`Go to key at ${k.time.toFixed(2)} seconds`}
              onClick={() => seek(Math.round(k.time * fps))}
            >
              <Diamond size={9} fill="currentColor" />
            </button>
          ))}
      </div>
    </div>
  );
}
