// What the chat panel shows, built from loop events. The provider conversation is kept
// separately (wire messages); these items are for people.
import type { LoopEvent } from './loop/runAgent';
import { stepLabel } from './stepLabels';

export type StepStatus = 'running' | 'waiting' | 'done' | 'error' | 'declined';

export type ChatItem =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; text: string; streaming: boolean }
  | {
      kind: 'step';
      id: string;
      name: string;
      input: Record<string, unknown>;
      label: string;
      status: StepStatus;
      detail?: string;
      progress?: string;
    }
  | {
      kind: 'notice';
      id: string;
      text: string;
      tone: 'info' | 'error';
      /** The message to send again from a Try again button. */
      retry?: string;
      /** Shows a button that opens the agent's settings. */
      settings?: boolean;
    };

export type StepItem = Extract<ChatItem, { kind: 'step' }>;

let counter = 0;
export const itemId = () => `item-${++counter}`;

function finishStep(item: StepItem, event: Extract<LoopEvent, { kind: 'stepDone' }>): StepItem {
  const status: StepStatus = event.declined ? 'declined' : event.isError ? 'error' : 'done';
  return {
    ...item,
    status,
    label: stepLabel(item.name, item.input, true),
    detail: event.result,
    progress: undefined,
  };
}

function replyText(event: Extract<LoopEvent, { kind: 'reply' }>) {
  return event.message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('');
}

/** Applies one loop event to the chat. */
export function applyEvent(items: ChatItem[], event: LoopEvent): ChatItem[] {
  const last = items.at(-1);
  const streaming = last?.kind === 'assistant' && last.streaming ? last : undefined;
  switch (event.kind) {
    case 'text':
      if (!event.text) return items;
      if (streaming)
        return [...items.slice(0, -1), { ...streaming, text: streaming.text + event.text }];
      return [...items, { kind: 'assistant', id: itemId(), text: event.text, streaming: true }];
    case 'reply': {
      const text = replyText(event);
      if (streaming) {
        const finished = text || streaming.text;
        if (!finished.trim()) return items.slice(0, -1);
        return [...items.slice(0, -1), { ...streaming, text: finished, streaming: false }];
      }
      return text.trim()
        ? [...items, { kind: 'assistant', id: itemId(), text, streaming: false }]
        : items;
    }
    case 'step': {
      const { id, name, input } = event;
      const label = stepLabel(name, input, false);
      return [...items, { kind: 'step', id, name, input, label, status: 'running' }];
    }
    case 'stepDone':
      return items.map((item) =>
        item.kind === 'step' && item.id === event.id ? finishStep(item, event) : item,
      );
    case 'notice':
      return [...items, { kind: 'notice', id: itemId(), text: event.text, tone: 'info' }];
    default:
      return items;
  }
}

/** Updates the step that is running: progress text, or waiting for the user. */
export function withProgress(items: ChatItem[], text: string, waiting = false): ChatItem[] {
  let index = items.length - 1;
  while (index >= 0) {
    const item = items[index];
    if (item.kind === 'step' && (item.status === 'running' || item.status === 'waiting')) break;
    index--;
  }
  if (index < 0) return items;
  return items.map((item, i) =>
    i === index && item.kind === 'step'
      ? { ...item, progress: text, status: waiting ? 'waiting' : 'running' }
      : item,
  );
}

/** Consecutive steps shown together, between messages. */
export type ChatGroup =
  | { kind: 'steps'; id: string; steps: StepItem[] }
  | Exclude<ChatItem, { kind: 'step' }>;

export function groupSteps(items: ChatItem[]): ChatGroup[] {
  const groups: ChatGroup[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (item.kind !== 'step') groups.push(item);
    else if (last?.kind === 'steps') last.steps.push(item);
    else groups.push({ kind: 'steps', id: `steps-${item.id}`, steps: [item] });
  }
  return groups;
}

/** One line on what the agent is doing now, for the panel header. */
export function activity(items: ChatItem[], preparing: string, waiting: boolean) {
  if (waiting) return 'Waiting for you';
  const last = items.at(-1);
  if (last?.kind === 'step' && last.status === 'running')
    return last.progress ? `${last.label} · ${last.progress}` : `${last.label}…`;
  if (preparing) return preparing;
  if (last?.kind === 'assistant' && last.streaming) return 'Writing…';
  return 'Thinking…';
}
