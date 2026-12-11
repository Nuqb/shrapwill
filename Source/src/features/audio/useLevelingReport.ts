import { useEffect, useState } from 'react';
import { measureLoudness } from '../../services/desktop/audio';
import type { LevelingReport } from '../../types';

export type LoudnessState =
  | { status: 'measuring' }
  | { status: 'ready'; report: LevelingReport }
  | { status: 'error'; error: string };

/** Measures the given clips once; a closed dialog ignores a late result. */
export function useLevelingReport(clipIds: string[]): LoudnessState {
  const [state, setState] = useState<LoudnessState>({ status: 'measuring' });
  const key = clipIds.join('\n');
  useEffect(() => {
    let current = true;
    const ids = key ? key.split('\n') : [];
    if (!ids.length) {
      setState({ status: 'error', error: 'No clips with audio on the selected tracks.' });
      return;
    }
    setState({ status: 'measuring' });
    measureLoudness(ids).then(
      (report) => current && setState({ status: 'ready', report }),
      (error) => current && setState({ status: 'error', error: String(error) }),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return state;
}
