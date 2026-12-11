import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Dropdown } from '../fields/Dropdown';
import type { TranscriptionControls } from './useTranscriptionSettings';
import type { CloudService } from '../../services/desktop/transcription';

type Props = { service: CloudService; controls: TranscriptionControls };

/** Notes for models that time words differently from the rest of their service. */
const modelNotes: Record<string, string> = {
  'gpt-transcribe': 'Most accurate. Word times come from your local model.',
  'gpt-4o-transcribe': 'Word times come from your local model.',
  'gpt-4o-mini-transcribe': 'Faster and cheaper. Word times come from your local model.',
  'whisper-1': 'Exact word timing.',
};

const choiceOf = ({ service, controls }: Props) =>
  controls.view?.settings.cloud[service.id] ?? { model: '', endpoint: '' };

/** The cloud service's model: a list for known services, a name for custom ones. */
export function CloudModelField(props: Props) {
  const { service, controls } = props;
  const choice = choiceOf(props);
  if (service.customEndpoint) {
    return (
      <input
        className="speech-input"
        aria-label="Model"
        defaultValue={choice.model}
        placeholder="whisper-1"
        disabled={controls.busy}
        onBlur={(event) => {
          const model = event.target.value.trim();
          if (model !== choice.model) void controls.changeCloud(service.id, { model });
        }}
      />
    );
  }
  return (
    <Dropdown
      label="Model"
      value={choice.model || service.defaultModel}
      disabled={controls.busy}
      options={service.models.map((model, index) => ({
        value: model,
        label: model,
        detail: modelNotes[model],
        meta: index === 0 ? 'Recommended' : undefined,
      }))}
      onChange={(model) => void controls.changeCloud(service.id, { model })}
    />
  );
}

/** Address, API key and the upload notice for the chosen cloud service. */
export function CloudServiceFields(props: Props) {
  const { service, controls } = props;
  const choice = choiceOf(props);
  return (
    <>
      {service.customEndpoint && (
        <label className="speech-field">
          <span>Service address</span>
          <input
            className="speech-input"
            defaultValue={choice.endpoint}
            placeholder="https://example.com/v1"
            disabled={controls.busy}
            onBlur={(event) => {
              const endpoint = event.target.value.trim();
              if (endpoint !== choice.endpoint) void controls.changeCloud(service.id, { endpoint });
            }}
          />
        </label>
      )}
      <ApiKeyFields {...props} />
      <p className="speech-note">
        Audio is uploaded to {service.name} while it is selected, and its pricing applies.{' '}
        {service.labelsSpeakers
          ? `${service.name} also tells the speakers apart. Matching them to your saved voices stays on this computer.`
          : 'Speaker detection stays on this computer; choose Deepgram, ElevenLabs, AssemblyAI or Speechmatics to have the service tell speakers apart.'}
        {service.keyUrl && <> Get a key at {service.keyUrl}.</>}
      </p>
    </>
  );
}

/** Saves, tests or removes the service's API key. */
function ApiKeyFields({ service, controls }: Props) {
  const { view, busy } = controls;
  const [key, setKey] = useState('');
  const hasKey = view?.keys[service.id];
  return (
    <div className="speech-field">
      <span>API key</span>
      {hasKey ? (
        <div className="speech-key">
          <span className="speech-key-saved">
            <KeyRound size={14} /> Saved in Windows Credential Manager
          </span>
          <button type="button" disabled={busy} onClick={() => void controls.testKey(service.id)}>
            Test key
          </button>
          <button type="button" disabled={busy} onClick={() => void controls.removeKey(service.id)}>
            Remove key
          </button>
        </div>
      ) : (
        <form
          className="speech-key"
          onSubmit={(event) => {
            event.preventDefault();
            void controls.saveKey(service.id, key).then((saved) => saved && setKey(''));
          }}
        >
          <input
            className="speech-input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label={`${service.name} API key`}
            placeholder="Paste your API key"
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
          <button type="submit" className="primary" disabled={busy || !key.trim()}>
            Save key
          </button>
        </form>
      )}
    </div>
  );
}
