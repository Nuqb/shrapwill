import { RefreshCw } from 'lucide-react';
import { Dropdown } from '../fields/Dropdown';
import type { AssistantProvider } from '../../services/desktop/assistant';
import { AgentKeyFields } from './AgentKeyFields';
import { AgentStatus } from './AgentCard';
import { choiceFor, type AgentControls } from './useAgentSettings';

type Props = { controls: AgentControls; provider: AssistantProvider };

const effortNames: Record<string, string> = {
  low: 'Low — fastest',
  medium: 'Medium',
  high: 'High — recommended',
  xhigh: 'Extra high',
  max: 'Maximum — slowest',
};

/** Provider, model, key and limits of the built-in agent. */
export function AgentProviderFields({ controls }: { controls: AgentControls }) {
  const view = controls.view!;
  const provider =
    view.providers.find((item) => item.id === view.settings.provider) ?? view.providers[0];
  return (
    <>
      <div className="speech-row">
        <div className="speech-field">
          <span>Provider</span>
          <Dropdown
            label="Provider"
            value={provider.id}
            disabled={controls.busy}
            options={view.providers.map((item) => ({
              value: item.id,
              label: item.name,
              detail: item.needsEndpoint ? 'Ollama, LM Studio and similar servers' : undefined,
            }))}
            onChange={(id) => void controls.chooseProvider(id)}
          />
        </div>
        <ModelField key={provider.id} provider={provider} controls={controls} />
      </div>
      {provider.needsEndpoint && <EndpointField provider={provider} controls={controls} />}
      <AgentKeyFields key={provider.id} provider={provider} controls={controls} />
      <Limits provider={provider} controls={controls} />
      <div className="agent-card-foot">
        <button type="button" disabled={controls.busy} onClick={() => void controls.test()}>
          Test connection
        </button>
        <small>
          Messages, a project summary (file names, no folders) and step results go to{' '}
          {provider.name}. Its pricing applies.
        </small>
      </div>
      <AgentStatus controls={controls} />
    </>
  );
}

/** A list from the provider when loaded, otherwise a name typed by the user. */
function ModelField({ provider, controls }: Props) {
  const choice = choiceFor(controls.view!, provider.id);
  const current = choice.model || provider.defaultModel;
  const models = controls.models.includes(current)
    ? controls.models
    : [current, ...controls.models].filter(Boolean);
  return (
    <div className="speech-field">
      <span>Model</span>
      <div className="agent-inline">
        {controls.models.length ? (
          <Dropdown
            label="Model"
            value={current}
            disabled={controls.busy}
            options={models.map((model) => ({ value: model, label: model }))}
            onChange={(model) => void controls.changeChoice(provider.id, { model })}
          />
        ) : (
          <input
            className="speech-input"
            aria-label="Model"
            defaultValue={current}
            placeholder={provider.defaultModel || 'Type a model name'}
            disabled={controls.busy}
            onBlur={(event) => {
              const model = event.target.value.trim();
              if (model !== choice.model) void controls.changeChoice(provider.id, { model });
            }}
          />
        )}
        <button
          type="button"
          className="agent-icon-button"
          title="List the provider's models"
          aria-label="List models"
          disabled={controls.busy}
          onClick={() => void controls.loadModels()}
        >
          <RefreshCw size={14} />
        </button>
      </div>
    </div>
  );
}

function EndpointField({ provider, controls }: Props) {
  const choice = choiceFor(controls.view!, provider.id);
  return (
    <label className="speech-field">
      <span>Server address</span>
      <input
        className="speech-input"
        defaultValue={choice.endpoint}
        placeholder="http://localhost:11434/v1"
        disabled={controls.busy}
        onBlur={(event) => {
          const endpoint = event.target.value.trim();
          if (endpoint !== choice.endpoint) void controls.changeChoice(provider.id, { endpoint });
        }}
      />
    </label>
  );
}

function Limits({ provider, controls }: Props) {
  const { settings, efforts } = controls.view!;
  const { busy } = controls;
  return (
    <div className="speech-row">
      <label className="speech-field">
        <span>Steps per message</span>
        <input
          className="speech-input"
          type="number"
          min={1}
          max={200}
          defaultValue={settings.maxSteps}
          disabled={busy}
          onBlur={(event) => {
            const maxSteps = Math.round(Number(event.target.value));
            if (maxSteps >= 1 && maxSteps <= 200 && maxSteps !== settings.maxSteps)
              void controls.change({ maxSteps });
          }}
        />
      </label>
      {provider.id === 'anthropic' && (
        <div className="speech-field">
          <span>Thinking</span>
          <Dropdown
            label="Thinking effort"
            value={settings.effort}
            disabled={busy}
            options={efforts.map((effort) => ({
              value: effort,
              label: effortNames[effort] ?? effort,
            }))}
            onChange={(effort) => void controls.change({ effort })}
          />
        </div>
      )}
    </div>
  );
}
