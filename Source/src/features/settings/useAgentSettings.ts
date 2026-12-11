import { useEffect, useRef, useState } from 'react';
import {
  getAssistant,
  listAssistantModels,
  removeAssistantKey,
  saveAssistant,
  saveAssistantKey,
  testAssistant,
  type AssistantSettings,
  type AssistantView,
  type ProviderChoice,
} from '../../services/desktop/assistant';

const emptyChoice: ProviderChoice = { model: '', endpoint: '', keySource: '' };

/** Loads and changes the AI agent settings. Keys go straight to Windows Credential Manager. */
export function useAgentSettings() {
  const [view, setView] = useState<AssistantView>();
  const [models, setModels] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    getAssistant()
      .then((loaded) => live.current && setView(loaded))
      .catch((problem) => live.current && setError(String(problem)));
    return () => {
      live.current = false;
    };
  }, []);

  /** Runs a change and reports whether it worked. A string result is shown as a message. */
  async function run(action: () => Promise<AssistantView | string | void>, success = '') {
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

  const change = (patch: Partial<AssistantSettings>) =>
    view && run(() => saveAssistant({ ...view.settings, ...patch }));

  const changeChoice = (provider: string, patch: Partial<ProviderChoice>) => {
    if (!view) return;
    const current = view.settings.providers[provider] ?? emptyChoice;
    return change({
      providers: { ...view.settings.providers, [provider]: { ...current, ...patch } },
    });
  };

  const chooseProvider = (provider: string) => {
    setModels([]);
    return change({ provider });
  };

  const loadModels = () =>
    run(async () => {
      const found = await listAssistantModels();
      if (live.current) setModels(found);
      return found.length ? `Found ${found.length} models.` : 'The provider listed no models.';
    });

  return {
    view,
    models,
    error,
    notice,
    busy,
    change,
    changeChoice,
    chooseProvider,
    loadModels,
    saveKey: (provider: string, key: string) =>
      run(() => saveAssistantKey(provider, key), 'API key saved to Windows Credential Manager.'),
    removeKey: (provider: string) => run(() => removeAssistantKey(provider), 'API key removed.'),
    test: () => run(() => testAssistant()),
  };
}

export type AgentControls = ReturnType<typeof useAgentSettings>;

/** The provider's saved choice, with defaults filled in. */
export function choiceFor(view: AssistantView, provider: string): ProviderChoice {
  return view.settings.providers[provider] ?? emptyChoice;
}
