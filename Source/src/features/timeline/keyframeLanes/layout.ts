// Which keyframe rows the timeline shows and how tall they are. In the Bars, Value
// graph and Speed graph views, rows sit below the selected clip's track or, with
// "All clips", below every track that has keyframes; Diamonds shows no rows.
import type { Clip, KeyedProperty, Project, Track } from '../../../types';
import type { KeyframeView } from '../../../services/keyframePreferences';
import { keyedProperties } from '../../preview/keyframes';

/** Height of one property row: bars are a single strip, graphs need room for a curve. */
export const keyframeRowHeight = (view: KeyframeView) => (view === 'bars' ? 24 : 52);

/** The rows under one track: one per property any of `clips` animates. */
export interface KeyframeRows {
  track: Track;
  clips: Clip[];
  properties: KeyedProperty[];
  height: number;
}

const keyedIn = (clips: Clip[]) =>
  keyedProperties.filter((property) =>
    clips.some((clip) => clip.props.keyframes?.[property]?.length),
  );

export function keyframeRowsFor(
  project: Project,
  selected: string[],
  view: KeyframeView,
  allClips: boolean,
): KeyframeRows[] {
  if (view === 'diamonds') return [];
  const row = keyframeRowHeight(view);
  return project.tracks.flatMap((track): KeyframeRows[] => {
    const clips = track.clips.filter(
      (clip) => !!clip.props.keyframes && (allClips || selected.includes(clip.id)),
    );
    const properties = keyedIn(clips);
    if (!properties.length) return [];
    return [{ track, clips, properties, height: properties.length * row }];
  });
}

/** Extra height below each track, for stacking rows the way they are drawn. */
export const rowsBelow = (rows: KeyframeRows[]): Record<string, number> =>
  Object.fromEntries(rows.map((row) => [row.track.id, row.height]));
