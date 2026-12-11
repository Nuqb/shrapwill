import { ChevronDown } from 'lucide-react';
import type { Clip, Edit, FrameRate } from '../../types';
import { useTransitionSettings } from './useTransitionSettings';
import {
  missingContentNotice,
  missingPackRecipe,
  unavailableOriginal,
} from '../preview/ported/availability';
import { useTransitionPresets } from '../library/packPresets';
import { NumberField } from '../fields/NumberField';

type Props = {
  clip: Clip;
  fps: FrameRate;
  disabled: boolean;
  edit: (op: Edit) => Promise<unknown>;
};
export function TransitionControls({ clip, fps, disabled, edit }: Props) {
  const { frames, setFrames, commit } = useTransitionSettings({ clip, fps, edit });
  const transitionPresets = useTransitionPresets();
  const kind = clip.transition?.kind;
  const missing = !!kind && missingPackRecipe(kind);
  return (
    <div className="property-section">
      <h4>
        <ChevronDown size={13} /> Transition
      </h4>
      <select
        aria-label="Clip transition"
        value={clip.transition?.kind || 'none'}
        disabled={disabled}
        onChange={(e) => commit(e.target.value)}
      >
        <option value="none">None</option>
        {missing && (
          <option value={kind} disabled>
            Unavailable transition
          </option>
        )}
        {transitionPresets.map((preset) => (
          <option key={preset.kind} value={preset.kind} disabled={unavailableOriginal(preset.kind)}>
            {preset.name}
          </option>
        ))}
      </select>
      {missing && <p className="field-note">{missingContentNotice}</p>}
      {clip.transition && (
        <TransitionDuration
          frames={frames}
          max={clip.duration}
          disabled={disabled}
          onChange={setFrames}
          onCommit={() => commit(clip.transition!.kind)}
        />
      )}
      <p className="field-note">
        Transitions overlap the preceding clip and move linked audio with the incoming clip.
        Removing a transition keeps clip timing.
      </p>
    </div>
  );
}

function TransitionDuration({
  frames,
  max,
  disabled,
  onChange,
  onCommit,
}: {
  frames: number;
  max: number;
  disabled: boolean;
  onChange: (frames: number) => void;
  onCommit: () => void;
}) {
  return (
    <label className="numeric-field">
      <span>Duration (frames)</span>
      <NumberField
        aria-label="Transition duration"
        min={1}
        max={max}
        step={1}
        value={frames}
        disabled={disabled}
        onValue={(n) => onChange(Math.round(n))}
        onBlur={onCommit}
      />
    </label>
  );
}
