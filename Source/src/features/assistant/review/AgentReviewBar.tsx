import { Check, Eye, EyeOff, Trash2 } from 'lucide-react';
import { useEditor } from '../../../app/EditorContext';
import { overlayMotion } from '../../overlays/motion';
import { useAgentActivity } from '../activity';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Offers the agent's waiting changes: review them on the timeline, accept, or discard. */
export function AgentReviewBar() {
  const { agentReview: review } = useEditor();
  const working = useAgentActivity() !== null;
  if (!review.pending) return null;
  const reviewing = !!review.review;
  const { skipped } = review;
  return (
    <aside
      ref={overlayMotion}
      className={`agent-review-bar${reviewing ? ' reviewing' : ''}`}
      aria-label={`${review.client}'s changes`}
    >
      <span className="agent-review-text">
        {reviewing
          ? `Reviewing ${review.client}'s ${plural(review.count, 'change')}`
          : `${review.client} changed ${plural(review.count, 'item')}.`}
      </span>
      {skipped.length > 0 && (
        <details className="agent-review-skipped">
          <summary>{skipped.length} kept as you edited them</summary>
          <ul>
            {skipped.map((skip) => (
              <li key={`${skip.kind}-${skip.id}`}>
                <strong>{skip.name || skip.id}</strong> {skip.reason}
              </li>
            ))}
          </ul>
          <p>Your version is kept for these.</p>
        </details>
      )}
      <button type="button" onClick={reviewing ? review.close : () => void review.open()}>
        {reviewing ? <EyeOff size={14} /> : <Eye size={14} />} {reviewing ? 'Back' : 'Review'}
      </button>
      <button type="button" onClick={() => void review.discard()}>
        <Trash2 size={14} /> Discard
      </button>
      <button
        type="button"
        className="primary"
        disabled={working}
        title={working ? `Wait for ${review.client} to finish` : 'Apply as one undo step'}
        onClick={() => void review.accept()}
      >
        <Check size={14} /> Accept
      </button>
    </aside>
  );
}
