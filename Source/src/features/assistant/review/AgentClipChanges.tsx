import { describeValue, useAgentMarks } from './AgentMarks';

/** Readable names for the clip fields the agent changes most. */
const names: Record<string, string> = {
  start: 'Position on the timeline',
  duration: 'Length',
  track: 'Track',
  in: 'Start in the media',
  name: 'Name',
  mediaId: 'Media',
  title: 'Title text and style',
  link: 'Linked clips',
};

const nameOf = (path: string) => {
  const last = path.split('.').at(-1) ?? path;
  const words = last.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return names[path] ?? names[last] ?? words.charAt(0).toUpperCase() + words.slice(1);
};

/** While reviewing, lists what the agent changed on the inspected clip and the old values. */
export function AgentClipChanges({ clipId }: { clipId?: string }) {
  const change = useAgentMarks().clips.get(clipId ?? '');
  if (!change) return <p className="inspector-lock-note">Reviewing. Leave review to edit.</p>;
  if (change.kind === 'added')
    return <p className="agent-changes-list">The agent added this clip. Leave review to edit.</p>;
  return (
    <div className="agent-changes-list">
      The agent changed this clip:
      <ul>
        {change.fields.map((field) => (
          <li key={field.path}>
            {nameOf(field.path)}
            {typeof field.previous === 'object' && field.previous !== null
              ? ''
              : ` (was ${describeValue(field.previous)})`}
          </li>
        ))}
      </ul>
    </div>
  );
}
