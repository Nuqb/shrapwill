import { FastForward } from 'lucide-react';
import { usePreview } from './context';
import { NumberField } from '../fields/NumberField';
import {
  maxPlaybackSpeed,
  minPlaybackSpeed,
  nextPlaybackSpeed,
} from '../../services/playbackSpeed';

/**
 * How fast the player plays: the button steps 1× → 2× → 4×, and the box takes
 * any speed from 0.1× to 4×. Only viewing speeds up; clips keep their timing.
 */
export function PlaybackSpeed() {
  const { rate, changeRate } = usePreview();
  const next = nextPlaybackSpeed(rate);
  return (
    <div className="playback-speed">
      <button
        type="button"
        title={`Player speed (click for ${next}×)`}
        aria-label={`Player speed ${rate}×, switch to ${next}×`}
        aria-pressed={rate !== 1}
        onClick={() => changeRate(next)}
      >
        <FastForward size={15} />
      </button>
      <NumberField
        aria-label="Player speed"
        title={`Type a player speed from ${minPlaybackSpeed}× to ${maxPlaybackSpeed}×`}
        min={minPlaybackSpeed}
        max={maxPlaybackSpeed}
        step={0.1}
        value={rate}
        onValue={changeRate}
      />
      <span aria-hidden="true">×</span>
    </div>
  );
}
