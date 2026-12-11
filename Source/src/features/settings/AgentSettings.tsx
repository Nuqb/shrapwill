import { Bot, ShieldCheck } from 'lucide-react';
import { AgentCard, AgentStatus, SettingSwitch } from './AgentCard';
import { AgentProviderFields } from './AgentProviderFields';
import { ExternalAppsSettings } from './ExternalAppsSettings';
import { useAgentSettings, type AgentControls } from './useAgentSettings';

/** The built-in agent, access for other AI apps, and the permissions both share. */
export function AgentSettings() {
  const controls = useAgentSettings();
  const { view, error, busy } = controls;
  if (!view) {
    return (
      <div className="appearance-settings">
        {error ? <p role="alert">{error}</p> : <p>Loading…</p>}
      </div>
    );
  }
  const { settings } = view;
  return (
    <div className="appearance-settings agent-settings">
      <AgentCard
        icon={<Bot size={18} />}
        title="Built-in agent"
        detail="Chat with an AI that edits your project, using your own provider."
        toggle={{
          checked: settings.enabled,
          disabled: busy,
          onChange: (enabled) => void controls.change({ enabled }),
        }}
      >
        <AgentProviderFields controls={controls} />
      </AgentCard>
      <ExternalAppsSettings controls={controls} />
      {(settings.enabled || settings.externalApps) && <Permissions controls={controls} />}
      {!settings.enabled && <AgentStatus controls={controls} />}
    </div>
  );
}

function Permissions({ controls }: { controls: AgentControls }) {
  const { settings } = controls.view!;
  const { busy } = controls;
  return (
    <AgentCard
      icon={<ShieldCheck size={18} />}
      title="Permissions"
      detail="For Henry and other AI apps."
    >
      <SettingSwitch
        label="See and hear footage"
        detail="Sends preview frames and transcripts of your clips to the AI."
        checked={settings.allowFootage}
        disabled={busy}
        onChange={(allowFootage) => void controls.change({ allowFootage })}
      />
      <SettingSwitch
        label="Ask before risky actions"
        detail={
          settings.confirmRisky
            ? 'Saving, exporting, opening projects and changing settings wait for you.'
            : 'Off: the AI saves, exports and opens projects without asking.'
        }
        checked={settings.confirmRisky}
        disabled={busy}
        onChange={(confirmRisky) => void controls.change({ confirmRisky })}
      />
    </AgentCard>
  );
}
