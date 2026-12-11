import { useEffect, useState } from 'react';
import { desktop } from '../../services/desktop/client';
import { assistantChanged, getAssistant } from '../../services/desktop/assistant';

export type AgentStatus = { enabled: boolean; label: string };

/** Whether the agent is on, and which provider and model it uses, kept current. */
export function useAgentStatus() {
  const [status, setStatus] = useState<AgentStatus>({ enabled: false, label: '' });
  useEffect(() => {
    if (!desktop) return;
    let live = true;
    const load = () =>
      void getAssistant()
        .then(({ settings, providers }) => {
          const provider = providers.find((p) => p.id === settings.provider);
          const model = settings.providers[settings.provider]?.model || provider?.defaultModel;
          const label = [provider?.name, model].filter(Boolean).join(' · ');
          if (live) setStatus({ enabled: settings.enabled, label });
        })
        .catch(() => live && setStatus({ enabled: false, label: '' }));
    load();
    window.addEventListener(assistantChanged, load);
    return () => {
      live = false;
      window.removeEventListener(assistantChanged, load);
    };
  }, []);
  return status;
}
