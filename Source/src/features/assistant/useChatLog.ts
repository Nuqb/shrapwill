import { useMemo, useState } from 'react';
import type { Usage } from '../../services/desktop/assistant';
import { applyEvent, itemId, withProgress, type ChatItem } from './conversation';
import type { LoopEvent } from './loop/runAgent';
import { preparingLabel } from './stepLabels';

const noUsage: Usage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
const addUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cachedTokens: a.cachedTokens + b.cachedTokens,
});

type Notice = Omit<Extract<ChatItem, { kind: 'notice' }>, 'kind' | 'id'>;

/** What the chat panel shows, and the tokens this chat has used. */
export function useChatLog() {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [usage, setUsage] = useState<Usage>(noUsage);
  /** The step the model is writing, before it runs. */
  const [preparing, setPreparing] = useState('');
  const log = useMemo(() => {
    const add = (item: ChatItem) => setItems((current) => [...current, item]);
    return {
      user: (text: string) => add({ kind: 'user', id: itemId(), text }),
      notice: (notice: Notice) => add({ kind: 'notice', id: itemId(), ...notice }),
      progress: (text: string, waiting = false) =>
        setItems((current) => withProgress(current, text, waiting)),
      onEvent: (event: LoopEvent) => {
        if (event.kind === 'usage') return setUsage((total) => addUsage(total, event.usage));
        if (event.kind === 'toolStarted') return setPreparing(preparingLabel(event.name));
        if (event.kind === 'step' || event.kind === 'reply') setPreparing('');
        setItems((current) => applyEvent(current, event));
      },
      clear: () => {
        setItems([]);
        setUsage(noUsage);
        setPreparing('');
      },
    };
  }, []);
  return { items, usage, preparing, ...log };
}
