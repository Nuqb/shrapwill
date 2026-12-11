import { call, type Workspace } from './client';
import type { AudioSettings, LevelingReport } from '../../types';

export const prepareAudio = (id: string, settings: AudioSettings) =>
  call<string>('prepare_audio', { id, settings });

/** Measures clips' loudness over time and proposes volume changes; runs as a background job. */
export const measureLoudness = (ids: string[], workspace?: Workspace) =>
  call<LevelingReport>('measure_loudness', { ids, workspace });
