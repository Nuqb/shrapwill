import { InspectorSlider } from './InspectorSlider';

export function AnimationDuration({
  frames,
  maxFrames,
  fps,
  disabled,
  onChange,
  onCommit,
}: {
  frames: number;
  maxFrames: number;
  fps: number;
  disabled: boolean;
  onChange: (frames: number) => void;
  onCommit: (frames: number) => void;
}) {
  const toFrames = (seconds: number) => Math.max(1, Math.min(maxFrames, Math.round(seconds * fps)));
  return (
    <footer className="inspector-footer animation-duration">
      <InspectorSlider
        label="Duration (s)"
        value={Math.min(frames, maxFrames) / fps}
        min={1 / fps}
        max={maxFrames / fps}
        step={1 / fps}
        decimals={3}
        disabled={disabled}
        onChange={(seconds) => onChange(toFrames(seconds))}
        onCommit={(seconds) => onCommit(toFrames(seconds))}
      />
    </footer>
  );
}
