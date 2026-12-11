import { useState } from 'react';
import { MessageCircleQuestion, ShieldQuestion } from 'lucide-react';
import type { PendingQuestion } from './useAssistant';

function Approval({ pending }: { pending: Extract<PendingQuestion, { kind: 'confirm' }> }) {
  return (
    <div className="assistant-card" role="group" aria-label="Approval needed">
      <p className="assistant-card-title">
        <ShieldQuestion size={15} /> Approval needed
      </p>
      <p className="assistant-card-body">{pending.text}</p>
      <div className="assistant-card-actions">
        <button type="button" className="primary" onClick={() => pending.answer(true)}>
          Allow
        </button>
        <button type="button" onClick={() => pending.answer(false)}>
          Deny
        </button>
      </div>
    </div>
  );
}

function Question({ pending }: { pending: Extract<PendingQuestion, { kind: 'ask' }> }) {
  const [text, setText] = useState('');
  const { question, options } = pending.question;
  return (
    <div className="assistant-card" role="group" aria-label="Question from Henry">
      <p className="assistant-card-title">
        <MessageCircleQuestion size={15} /> {question}
      </p>
      {options.length > 0 && (
        <div className="assistant-card-actions">
          {options.map((option) => (
            <button key={option} type="button" onClick={() => pending.answer(option)}>
              {option}
            </button>
          ))}
        </div>
      )}
      <form
        className="assistant-card-answer"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) pending.answer(text.trim());
        }}
      >
        <input
          aria-label="Your answer"
          placeholder={options.length ? 'Or type your own answer' : 'Type your answer'}
          value={text}
          autoFocus={!options.length}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" disabled={!text.trim()}>
          Answer
        </button>
      </form>
    </div>
  );
}

/** An approval or a question the agent is waiting on. */
export function PendingCard({ pending }: { pending: PendingQuestion }) {
  return pending.kind === 'confirm' ? (
    <Approval pending={pending} />
  ) : (
    <Question pending={pending} />
  );
}
