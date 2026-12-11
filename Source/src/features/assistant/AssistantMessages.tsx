import { useLayoutEffect, useRef } from 'react';
import { useAssistantControls } from './AssistantContext';
import { AssistantNotice } from './AssistantNotice';
import { groupSteps, type ChatItem } from './conversation';
import { Markdown } from './Markdown';
import { PendingCard } from './PendingCard';
import { StepGroup } from './StepGroup';

function Item({ item }: { item: Exclude<ChatItem, { kind: 'step' }> }) {
  switch (item.kind) {
    case 'user':
      return <p className="assistant-message user">{item.text}</p>;
    case 'assistant':
      return (
        <div className={`assistant-message reply${item.streaming ? ' streaming' : ''}`}>
          <Markdown text={item.text} />
        </div>
      );
    case 'notice':
      return <AssistantNotice item={item} />;
  }
}

/** How close to the end counts as "reading the newest message". */
const FOLLOW_DISTANCE = 80;

/** The conversation. It follows new messages unless the user scrolled up to read. */
export function AssistantMessages() {
  const { items, pending } = useAssistantControls();
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => {
    const element = list.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [items, pending]);
  return (
    <div
      ref={list}
      className="assistant-messages"
      aria-live="polite"
      onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
        following.current = scrollHeight - scrollTop - clientHeight < FOLLOW_DISTANCE;
      }}
    >
      {groupSteps(items).map((group) =>
        group.kind === 'steps' ? (
          <StepGroup key={group.id} steps={group.steps} />
        ) : (
          <Item key={group.id} item={group} />
        ),
      )}
      {pending && <PendingCard pending={pending} />}
    </div>
  );
}
