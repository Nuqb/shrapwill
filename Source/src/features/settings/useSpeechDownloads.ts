import { useEffect, useRef, useState } from 'react';
import { listenToSpeechDownloads } from '../../services/desktop/transcription';

type Download = { job: string; progress: number };
type Finished = {
  model: string;
  status: 'complete' | 'cancelled' | 'failed';
  message: string | null;
};

/** Tracks the model downloads started from this page. */
export function useSpeechDownloads(onFinished: (result: Finished) => void) {
  const [downloads, setDownloads] = useState<Record<string, Download>>({});
  const jobs = useRef(new Map<string, string>());
  const finished = useRef(onFinished);
  finished.current = onFinished;

  useEffect(() => {
    let live = true;
    let stop: (() => void) | undefined;
    void listenToSpeechDownloads((event) => {
      const model = jobs.current.get(event.id);
      if (!model || !live) return;
      if (event.status === 'running') {
        setDownloads((old) => ({ ...old, [model]: { job: event.id, progress: event.progress } }));
        return;
      }
      jobs.current.delete(event.id);
      setDownloads(({ [model]: _, ...rest }) => rest);
      finished.current({ ...(event as Omit<Finished, 'model'>), model });
    }).then((unlisten) => (live ? (stop = unlisten) : unlisten()));
    return () => {
      live = false;
      stop?.();
    };
  }, []);

  return {
    downloads,
    started(model: string, job: string) {
      jobs.current.set(job, model);
      setDownloads((old) => ({ ...old, [model]: { job, progress: 0 } }));
    },
  };
}
