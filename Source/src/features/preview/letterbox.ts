import type { Properties, Keyframe } from '../../types';
import { progress } from './easing';

function eased(curve: Pick<Keyframe, 'ease' | 'curve'> | undefined, phase: number) {
  // Hold steps onto its destination exactly at the end of a keyframe segment.
  if (phase >= 1 - 1e-7) return 1;
  if (phase <= 0) return 0;
  return progress(curve ?? { ease: 'ease' }, phase);
}

/** Bar height in percent on the effect's range-relative, optionally looped clock. */
export function letterboxHeight(props: Properties, frame: number, span: number, fps: number) {
  const knobs = props.effectKnobs ?? [];
  const height = Math.min(50, Math.max(0, knobs[0] ?? 12.8));
  const seconds = (slot: number) => Math.max(0.05, Math.min(5, knobs[slot] ?? 0.5));
  const enter = (knobs[1] ?? 0) >= 0.5 ? seconds(2) * fps : 0;
  const exit = (knobs[3] ?? 0) >= 0.5 ? seconds(4) * fps : 0;
  const last = span - 1;
  if (last <= 0) return exit ? 0 : height;
  const fit = Math.min(1, last / (enter + exit || 1));
  if (enter && frame < enter * fit)
    return height * eased(props.letterboxCurves?.in, frame / (enter * fit));
  if (exit && frame >= last - exit * fit)
    return height * (1 - eased(props.letterboxCurves?.out, 1 - (last - frame) / (exit * fit)));
  return height;
}
