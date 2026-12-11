import { useEffect, useState } from 'react';
import { getTranscription, transcriptionChanged } from '../../services/desktop/transcription';

/** A short description of the chosen speech-to-text provider, kept current. */
export function useTranscriptionSummary() {
  const [summary, setSummary] = useState('');
  useEffect(() => {
    let live = true;
    const load = () =>
      void getTranscription()
        .then((view) => live && setSummary(view.summary))
        .catch(() => live && setSummary(''));
    load();
    window.addEventListener(transcriptionChanged, load);
    return () => {
      live = false;
      window.removeEventListener(transcriptionChanged, load);
    };
  }, []);
  return summary;
}
