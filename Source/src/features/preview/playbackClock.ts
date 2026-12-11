import { type FrameRate } from '../../types';
import type { Props } from './types';

export function playbackPosition({
  state,
  clock,
  now,
  fps,
}: {
  state: Pick<Props, 'frame' | 'playing' | 'plan'>;
  /** Where playback started, when, and at what player speed (1 when omitted). */
  clock: { frame: number; time: number; rate?: number };
  now: number;
  fps: FrameRate;
}) {
  if (!state.playing || !state.plan) return { frame: state.frame, ended: false };
  const elapsed = (now - clock.time) * (clock.rate ?? 1);
  const frame = Math.floor(clock.frame + (elapsed * fps.num) / (1000 * fps.den));
  return {
    frame: Math.max(0, Math.min(frame, state.plan.duration - 1)),
    ended: frame >= state.plan.duration,
  };
}
