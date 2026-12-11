// What the agent changed, by clip and track, for the highlights shown while reviewing.
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type {
  ClipChange,
  DraftChanges,
  FieldChange,
  TrackChange,
} from '../../../services/desktop/agentDraft';

export type AgentMarks = {
  clips: Map<string, ClipChange>;
  tracks: Map<string, TrackChange>;
  /** Clips the agent removed, by the track they were on. */
  removed: Map<string, ClipChange[]>;
};

const none: AgentMarks = { clips: new Map(), tracks: new Map(), removed: new Map() };
const MarksContext = createContext<AgentMarks>(none);

export function marksOf(changes: DraftChanges): AgentMarks {
  const clips = new Map<string, ClipChange>();
  const removed = new Map<string, ClipChange[]>();
  for (const change of changes.clips) {
    if (change.kind !== 'removed') clips.set(change.id, change);
    else removed.set(change.trackId, [...(removed.get(change.trackId) ?? []), change]);
  }
  return { clips, tracks: new Map(changes.tracks.map((t) => [t.id, t])), removed };
}

export function AgentMarksProvider(props: { changes?: DraftChanges; children: ReactNode }) {
  const { changes, children } = props;
  const marks = useMemo(() => (changes ? marksOf(changes) : none), [changes]);
  return <MarksContext.Provider value={marks}>{children}</MarksContext.Provider>;
}

export const useAgentMarks = () => useContext(MarksContext);

/** The class a timeline clip gets while reviewing: added or changed by the agent. */
export function clipMarkClass(marks: AgentMarks, id: string) {
  const change = marks.clips.get(id);
  return change ? `agent-${change.kind}` : '';
}

/** A value as the user had it, for "was …" tooltips. */
export function describeValue(value: unknown): string {
  if (value === null || value === undefined) return 'not set';
  if (typeof value === 'number') return String(Math.round(value * 1000) / 1000);
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'string') return value || 'empty';
  return Array.isArray(value) ? `${value.length} items` : 'different settings';
}

/** The change to a clip field (`props.opacity`, `volume`), or one inside it, if any. */
export function fieldChange(change: ClipChange | undefined, path: string) {
  return change?.fields.find((f) => f.path === path || f.path.startsWith(`${path}.`));
}

const ClipContext = createContext<ClipChange | undefined>(undefined);

/** The inspected clip's changes, for the dots on its controls while reviewing. */
export function ClipMarksProvider(props: { clipId?: string; children: ReactNode }) {
  const change = useAgentMarks().clips.get(props.clipId ?? '');
  return <ClipContext.Provider value={change}>{props.children}</ClipContext.Provider>;
}

/** How the agent changed a field of the inspected clip, if it did. */
export const useClipFieldChange = (path: string) => fieldChange(useContext(ClipContext), path);

/** A dot beside a control whose value the agent changed, with the old value on hover. */
export function AgentMark({ field }: { field?: FieldChange }) {
  if (!field) return null;
  const was =
    field.path.split('.').length > 2
      ? 'changed by the agent'
      : `was ${describeValue(field.previous)}`;
  return (
    <span
      className="agent-mark"
      role="img"
      aria-label={`Changed: ${was}`}
      title={`Changed: ${was}`}
    />
  );
}
