import { useEffect, useRef, useState } from 'react';
import {
  cancelSpeechDownload,
  deleteSpeechModel,
  downloadSpeechModel,
  getTranscription,
  removeSpeechKey,
  saveSpeechKey,
  saveTranscription,
  testSpeechKey,
  type CloudChoice,
  type TranscriptionSettings,
  type TranscriptionView,
} from '../../services/desktop/transcription';
import { useSpeechDownloads } from './useSpeechDownloads';

/** Loads and changes the transcription settings, and tracks model downloads. */
export function useTranscriptionSettings() {
  const [view, setView] = useState<TranscriptionView>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  const reload = () =>
    getTranscription()
      .then((loaded) => live.current && setView(loaded))
      .catch((problem) => live.current && setError(String(problem)));
  const { downloads, started } = useSpeechDownloads(({ model, status, message }) => {
    if (status === 'failed') setError(message || 'The download failed.');
    if (status !== 'complete') return void reload();
    // A model chosen before it was downloaded becomes the active model once it arrives.
    void getTranscription()
      .then((fresh) => saveTranscription({ ...fresh.settings, localModel: model }))
      .then((saved) => live.current && setView(saved))
      .catch((problem) => live.current && setError(String(problem)));
  });

  useEffect(() => {
    live.current = true;
    void reload();
    return () => {
      live.current = false;
    };
  }, []);

  /** Runs a change and reports whether it worked. A string result is shown as a message. */
  async function run(action: () => Promise<TranscriptionView | string | void>, success = '') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = await action();
      if (!live.current) return false;
      if (typeof next === 'string') setNotice(next);
      else {
        if (next) setView(next);
        setNotice(success);
      }
      return true;
    } catch (problem) {
      if (live.current) setError(String(problem));
      return false;
    } finally {
      if (live.current) setBusy(false);
    }
  }

  const change = (patch: Partial<TranscriptionSettings>) =>
    view && run(() => saveTranscription({ ...view.settings, ...patch }));

  const changeCloud = (service: string, patch: Partial<CloudChoice>) => {
    if (!view) return;
    const current = view.settings.cloud[service] ?? { model: '', endpoint: '' };
    return change({ cloud: { ...view.settings.cloud, [service]: { ...current, ...patch } } });
  };

  return {
    view,
    error,
    notice,
    busy,
    downloads,
    change,
    changeCloud,
    download: (model: string) => run(async () => started(model, await downloadSpeechModel(model))),
    cancelDownload: (model: string) => {
      const job = downloads[model]?.job;
      if (job) void cancelSpeechDownload(job).catch(() => {});
    },
    deleteModel: (model: string) => run(() => deleteSpeechModel(model), 'Model deleted.'),
    saveKey: (service: string, key: string) =>
      run(() => saveSpeechKey(service, key), 'API key saved to Windows Credential Manager.'),
    removeKey: (service: string) => run(() => removeSpeechKey(service), 'API key removed.'),
    testKey: (service: string) => run(() => testSpeechKey(service)),
  };
}

export type TranscriptionControls = ReturnType<typeof useTranscriptionSettings>;
