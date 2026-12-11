import audioPresets from './presets.json';
import type { AudioSettings, Clip, LevelingReport, Project } from '../../types';

export const audioDefaults: AudioSettings = {
  humReduction: -60,
  hissNoiseVolume: 5,
  channels: 'stereo',
  balance: 0,
  pitch: 0,
  equalizer: Array(10).fill(0),
  normalize: false,
  normalizeTarget: -16,
  duckFadeDuration: 0.33,
  duckFadePosition: 0,
  duckFadeSplit: 0.24242424242424243,
  ducking: false,
  duckAmount: 12,
  denoise: 0,
  reverbReduction: 0,
  windRemoval: false,
  hiss: 0,
  dehum: 0,
  deess: 0,
  voiceFilter: 'none',
  voiceCharacter: 'none',
};
export const eqFrequencies = [
  '31 Hz',
  '63 Hz',
  '125 Hz',
  '250 Hz',
  '500 Hz',
  '1 kHz',
  '2 kHz',
  '4 kHz',
  '8 kHz',
  '16 kHz',
];
export const eqPresets: Record<string, number[]> = {
  Flat: Array(10).fill(0),
  'Bass boost': [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  'Treble boost': [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  Voice: [-6, -4, -2, 0, 2, 3, 4, 2, 0, -2],
  Music: [3, 2, 0, -1, -2, 0, 2, 3, 3, 2],
};
export const voiceFilters = audioPresets.filters;
export const voiceCharacters = audioPresets.characters;

export function effectiveAudio(value: AudioSettings) {
  const a = { ...value };
  for (const key of ['denoise', 'hiss', 'reverbReduction', 'dehum', 'deess'] as const) {
    if (a.enabled?.[key] === false) a[key] = 0;
  }
  return a;
}
export function needsAudioProcessing(value = audioDefaults) {
  const a = effectiveAudio(value);
  return (
    a.channels !== 'stereo' ||
    a.balance !== 0 ||
    a.pitch !== 0 ||
    a.equalizer.some((db) => db !== 0) ||
    a.normalize ||
    a.denoise > 0 ||
    a.reverbReduction > 0 ||
    a.windRemoval ||
    a.hiss > 0 ||
    a.dehum > 0 ||
    a.deess > 0 ||
    a.voiceFilter !== 'none' ||
    a.voiceCharacter !== 'none'
  );
}

/** Clips on the given tracks whose audio can be normalized (media with sound, audio enabled). */
export function trackAudioClips(project: Project, trackIds: string[]): Clip[] {
  const withAudio = new Set(project.assets.filter((a) => a.hasAudio).map((a) => a.id));
  return project.tracks
    .filter((t) => trackIds.includes(t.id))
    .flatMap((t) => t.clips)
    .filter((c) => c.audioEnabled && c.mediaId !== null && withAudio.has(c.mediaId));
}

export interface LevelingRow {
  id: string;
  name: string;
  /** Typical loudness in LUFS; `null` when silent. */
  typical: number | null;
  keys: [number, number][];
  /** Strongest cut (dB, 0 or below) and lift (dB, 0 or above) anywhere in the clip. */
  cut: number;
  lift: number;
}

/** Pairs each clip with its measurement and the volume changes leveling will add. */
export function levelingPlan(clips: Clip[], report: LevelingReport): LevelingRow[] {
  const proposals = new Map(report.clips.map((c) => [c.id, c]));
  return clips.map((clip) => {
    const proposal = proposals.get(clip.id);
    const keys = proposal?.keys ?? [];
    const values = keys.map(([, db]) => db);
    return {
      id: clip.id,
      name: clip.name,
      typical: proposal?.typical ?? null,
      keys,
      cut: Math.min(0, ...values),
      lift: Math.max(0, ...values),
    };
  });
}

/** Plain-language description of one clip's leveling. */
export function describeLeveling(row: LevelingRow) {
  if (row.typical === null) return 'Silent, left as is';
  const cut = row.cut <= -1 ? `loud parts down ${(-row.cut).toFixed(1)} dB` : '';
  const lift = row.lift >= 1 ? `quiet parts up ${row.lift.toFixed(1)} dB` : '';
  const text = [cut, lift].filter(Boolean).join(', ');
  return text ? text[0].toUpperCase() + text.slice(1) : 'Already even';
}
