import { useEffect, useRef, useState } from 'react';
import type { PuppetPin } from './rig';
import type { Subject, Detail } from './landmarks';

export function usePinSuggestions(disabled: boolean) {
  const [suggestions, setSuggestions] = useState<PuppetPin[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  useEffect(() => {
    if (disabled) cancel();
  }, [disabled]);
  function cancel() {
    current.current?.abort();
    current.current = null;
    setSuggestions([]);
    setBusy(false);
    setStatus('');
  }
  async function find(image: HTMLImageElement, subject: Subject, detail: Detail) {
    cancel();
    const job = new AbortController();
    current.current = job;
    setBusy(true);
    try {
      const { detectPins } = await import('./detect');
      if (job.signal.aborted) return;
      const result = await detectPins(image, subject, detail, job.signal);
      if (job.signal.aborted) return;
      setSuggestions(result);
      setStatus(
        result.some((pin) => pin.label === 'Upper silhouette')
          ? 'Two approximate pins from the visible outline. Check their positions before using them.'
          : result.length
            ? `Review ${result.length} suggested pins.`
            : 'No confident pins found. Choose Head nod or Custom motion to mark a moving part.',
      );
    } catch (error) {
      if (!job.signal.aborted) {
        console.error('Puppet pin detection failed', error);
        setStatus('Pin detection could not finish. Try again or place pins on the photo.');
      }
    } finally {
      if (!job.signal.aborted) setBusy(false);
    }
  }
  return { suggestions, status, busy, find, cancel };
}
