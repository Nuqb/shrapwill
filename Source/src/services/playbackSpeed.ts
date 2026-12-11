/** Player speed: a viewing preference only; clips and exports keep their timing. */
export const minPlaybackSpeed = 0.1;
export const maxPlaybackSpeed = 4;
/** Speeds the speed button steps through. */
export const playbackSpeedSteps = [1, 2, 4] as const;
export const playbackSpeedStorageKey = 'shrapwill-playback-speed-v1';

/** Keeps a speed inside the allowed range, rounded to the nearest tenth. */
export function clampPlaybackSpeed(speed: number) {
  if (!Number.isFinite(speed)) return 1;
  const bounded = Math.min(maxPlaybackSpeed, Math.max(minPlaybackSpeed, speed));
  return Math.round(bounded * 10) / 10;
}

/** The next step after `speed`: 1× → 2× → 4× → 1×; an in-between speed goes to the next step up. */
export function nextPlaybackSpeed(speed: number) {
  return playbackSpeedSteps.find((step) => step > speed + 1e-9) ?? playbackSpeedSteps[0];
}

export function readPlaybackSpeed() {
  try {
    const stored = localStorage.getItem(playbackSpeedStorageKey);
    return stored === null ? 1 : clampPlaybackSpeed(Number(stored));
  } catch {
    return 1;
  }
}

export function savePlaybackSpeed(speed: number) {
  try {
    localStorage.setItem(playbackSpeedStorageKey, String(speed));
  } catch {
    // Storage can be unavailable; the speed still applies for this session.
  }
}
