import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Dropdown, type DropdownOption } from '../fields/Dropdown';
import type { AssistantProvider, KeySource, KeySources } from '../../services/desktop/assistant';
import { choiceFor, type AgentControls } from './useAgentSettings';

type Props = { provider: AssistantProvider; controls: AgentControls };

/** The key the agent would use now, in the order Automatic tries them. */
function keyInUse(source: KeySource, sources: KeySources, provider: AssistantProvider) {
  const captions = provider.captionKey && sources.captions;
  const environment = sources.environment;
  const saved = 'Saved in Windows Credential Manager';
  if (source === 'saved') return sources.saved ? saved : null;
  if (source === 'captions') return captions ? 'Using the key saved for captions' : null;
  if (source === 'environment') return environment ? `Using ${environment}` : null;
  if (sources.saved) return saved;
  if (captions) return 'Using the key saved for captions';
  return environment ? `Using ${environment}` : null;
}

function sourceOptions(provider: AssistantProvider, sources: KeySources) {
  const options: DropdownOption<KeySource>[] = [
    { value: '', label: 'Automatic', detail: 'The first key found' },
    { value: 'saved', label: 'Saved key', meta: sources.saved ? 'Saved' : '' },
  ];
  if (provider.captionKey && sources.captions)
    options.push({ value: 'captions', label: 'Captions key', meta: 'Saved' });
  if (sources.environment)
    options.push({ value: 'environment', label: sources.environment, meta: 'Found' });
  return options;
}

/** The key in use, a place to paste one, and (when there is a choice) where it comes from. */
export function AgentKeyFields({ provider, controls }: Props) {
  const view = controls.view!;
  const sources = view.keys[provider.id];
  const choice = choiceFor(view, provider.id);
  const options = sourceOptions(provider, sources);
  const using = keyInUse(choice.keySource, sources, provider);
  const savedInUse =
    using !== null && (choice.keySource === 'saved' || (choice.keySource === '' && sources.saved));
  return (
    <div className="speech-field">
      <span>{provider.keyRequired ? 'API key' : 'API key (only if your server needs one)'}</span>
      <div className="agent-inline">
        {using ? (
          <span className="agent-key-in-use">
            <KeyRound size={14} /> {using}
          </span>
        ) : (
          <PasteKey provider={provider} controls={controls} />
        )}
        {savedInUse && (
          <button
            type="button"
            disabled={controls.busy}
            onClick={() => void controls.removeKey(provider.id)}
          >
            Remove
          </button>
        )}
        {(options.length > 2 || choice.keySource !== '') && (
          <div className="agent-key-source">
            <Dropdown
              label="Use API key from"
              value={choice.keySource}
              options={options}
              disabled={controls.busy}
              onChange={(keySource) => void controls.changeChoice(provider.id, { keySource })}
            />
          </div>
        )}
      </div>
      {!using && provider.keyUrl && (
        <small className="agent-hint">Get one at {provider.keyUrl}</small>
      )}
    </div>
  );
}

function PasteKey({ provider, controls }: Props) {
  const [key, setKey] = useState('');
  return (
    <form
      className="agent-inline agent-paste-key"
      onSubmit={(event) => {
        event.preventDefault();
        void controls.saveKey(provider.id, key).then((done) => done && setKey(''));
      }}
    >
      <input
        className="speech-input"
        type="password"
        autoComplete="off"
        spellCheck={false}
        aria-label={`${provider.name} API key`}
        placeholder="Paste your API key"
        value={key}
        onChange={(event) => setKey(event.target.value)}
      />
      <button type="submit" className="primary" disabled={controls.busy || !key.trim()}>
        Save
      </button>
    </form>
  );
}
