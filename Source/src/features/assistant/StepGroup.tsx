import { AlertCircle, Ban, Check, ChevronRight, Hand, Loader2 } from 'lucide-react';
import type { StepItem, StepStatus } from './conversation';
import { detailsMotion } from '../motion/expandCollapse';

const icons: Record<StepStatus, React.ReactNode> = {
  running: <Loader2 size={13} className="spinning" />,
  waiting: <Hand size={13} />,
  done: <Check size={13} />,
  error: <AlertCircle size={13} />,
  declined: <Ban size={13} />,
};

const statusText: Partial<Record<StepStatus, string>> = {
  waiting: 'Waiting for you',
  declined: 'You declined',
  error: 'Failed',
};

function Step({ item }: { item: StepItem }) {
  const note = item.status === 'running' ? item.progress : statusText[item.status];
  const summary = (
    <>
      {icons[item.status]}
      <span className="assistant-step-label">{item.label}</span>
      {note && <small>{note}</small>}
      {item.detail && <ChevronRight size={12} className="assistant-step-open expand-chevron" />}
    </>
  );
  if (!item.detail) return <div className={`assistant-step ${item.status}`}>{summary}</div>;
  return (
    <details ref={detailsMotion} className={`assistant-step ${item.status}`}>
      <summary>{summary}</summary>
      <pre>{item.detail}</pre>
    </details>
  );
}

/** Groups of this many finished steps fold into one line. */
const FOLD_AT = 3;

/** The steps the agent took between two messages. */
export function StepGroup({ steps }: { steps: StepItem[] }) {
  const busy = steps.some((step) => step.status === 'running' || step.status === 'waiting');
  const list = (
    <div className="assistant-steps">
      {steps.map((step) => (
        <Step key={step.id} item={step} />
      ))}
    </div>
  );
  if (busy || steps.length < FOLD_AT) return list;
  const failed = steps.filter((step) => step.status === 'error').length;
  return (
    <details ref={detailsMotion} className="assistant-step-group">
      <summary>
        {failed ? <AlertCircle size={13} /> : <Check size={13} />}
        <span>
          {steps.length} steps{failed ? ` · ${failed} failed` : ''}
        </span>
        <ChevronRight size={12} className="assistant-step-open expand-chevron" />
      </summary>
      {list}
    </details>
  );
}
