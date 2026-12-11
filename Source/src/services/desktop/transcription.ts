import { call, events } from './client';

export type SpeechModel = {
  id: string;
  name: string;
  description: string;
  size: number;
  builtIn: boolean;
  installed: boolean;
  downloading: boolean;
};

export type CloudService = {
  id: string;
  name: string;
  models: string[];
  defaultModel: string;
  /** The service takes a base URL chosen by the user. */
  customEndpoint: boolean;
  /** Where the user can create an API key. */
  keyUrl: string;
  /** Whether the service tells the speakers apart itself. */
  labelsSpeakers: boolean;
};

export type CloudChoice = { model: string; endpoint: string };

export type TranscriptionSettings = {
  /** `local`, or the id of a cloud service. */
  provider: string;
  localModel: string;
  /** `auto`, or a language code such as `en`. */
  language: string;
  cloud: Record<string, CloudChoice>;
};

export type TranscriptionView = {
  settings: TranscriptionSettings;
  summary: string;
  models: SpeechModel[];
  services: CloudService[];
  /** Which services have a saved API key. */
  keys: Record<string, boolean>;
};

export const transcriptionChanged = 'shrapwill-transcription-changed';

function changed(view: TranscriptionView) {
  window.dispatchEvent(new Event(transcriptionChanged));
  return view;
}

export const getTranscription = () => call<TranscriptionView>('transcription_settings');
export const saveTranscription = (settings: TranscriptionSettings) =>
  call<TranscriptionView>('set_transcription_settings', { settings }).then(changed);
export const downloadSpeechModel = (id: string) => call<string>('download_speech_model', { id });
export const cancelSpeechDownload = (job: string) => call<void>('cancel_job', { id: job });
export const deleteSpeechModel = (id: string) =>
  call<TranscriptionView>('delete_speech_model', { id }).then(changed);
export const saveSpeechKey = (service: string, key: string) =>
  call<TranscriptionView>('set_speech_key', { service, key }).then(changed);
export const removeSpeechKey = (service: string) =>
  call<TranscriptionView>('remove_speech_key', { service }).then(changed);
export const testSpeechKey = (service: string) => call<string>('test_speech_key', { service });

export type DownloadProgress = {
  id: string;
  progress: number;
  status: 'running' | 'complete' | 'cancelled' | 'failed';
  message: string | null;
};

/** Reports progress of speech model downloads. Returns a function that stops listening. */
export async function listenToSpeechDownloads(callback: (event: DownloadProgress) => void) {
  return events<DownloadProgress & { kind: string }>('job', ({ payload }) => {
    if (payload.kind === 'download') callback(payload);
  });
}
