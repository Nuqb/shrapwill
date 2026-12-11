import { useState } from 'react';
import { ScanLine } from 'lucide-react';
import type { Subject, Detail } from './landmarks';
import type { usePinSuggestions } from './usePinSuggestions';
export function PinSetup({
  detection,
  find,
  accept,
  hasPins,
  ready,
  busy,
}: {
  detection: ReturnType<typeof usePinSuggestions>;
  find: (subject: Subject, detail: Detail) => void;
  accept: () => void;
  hasPins: boolean;
  ready: boolean;
  busy: boolean;
}) {
  const [subject, setSubject] = useState<Subject>('body');
  const [detail, setDetail] = useState<Detail>('basic');
  const reviewing = detection.suggestions.length > 0;
  return (
    <section>
      <h4>
        <ScanLine size={15} /> Place anchors
      </h4>
      <p>
        Click joints on the photo, or find visible joints automatically. Each new pin connects to
        the selected pin.
      </p>
      <div className="puppet-fields">
        <label>
          Subject
          <select
            value={subject}
            onChange={(e) => {
              detection.cancel();
              setSubject(e.target.value as Subject);
            }}
          >
            <option value="body">Body</option>
            <option value="hand">Hand</option>
          </select>
        </label>
        <label>
          Pin detail
          <select
            value={detail}
            onChange={(e) => {
              detection.cancel();
              setDetail(e.target.value as Detail);
            }}
          >
            <option value="basic">Basic</option>
            <option value="detailed">Detailed</option>
          </select>
        </label>
      </div>
      <div className="puppet-actions">
        {reviewing ? (
          <button
            onClick={() => {
              accept();
            }}
          >
            {hasPins ? 'Replace pins' : 'Use pins'}
          </button>
        ) : (
          <button disabled={!ready || detection.busy || busy} onClick={() => find(subject, detail)}>
            {detection.busy ? 'Finding pins…' : 'Find pins'}
          </button>
        )}
        {(reviewing || detection.busy) && <button onClick={detection.cancel}>Cancel</button>}
      </div>
      <p role="status">{detection.status}</p>
    </section>
  );
}
