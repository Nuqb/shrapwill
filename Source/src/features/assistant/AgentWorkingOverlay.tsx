import { Loader2, Square } from 'lucide-react';
import { useAgentActivity } from './activity';

/** A small status chip while the built-in agent or an outside AI app works. The agent
 * edits its own draft, so the user keeps editing; the changes wait for review. */
export function AgentWorkingOverlay() {
  const activity = useAgentActivity();
  if (!activity) return null;
  const who = activity.kind === 'external' ? activity.client : 'Henry';
  return (
    <div className="agent-working" role="status">
      <Loader2 size={14} className="spinning" />
      <span>{who} is working</span>
      <button type="button" onClick={activity.stop}>
        <Square size={11} /> Stop
      </button>
    </div>
  );
}
