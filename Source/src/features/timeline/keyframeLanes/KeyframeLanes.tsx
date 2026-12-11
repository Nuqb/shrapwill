import { useMemo } from 'react';
import type { Clip, KeyedProperty, Keyframe } from '../../../types';
import type { KeyframeView } from '../../../services/keyframePreferences';
import { curveOf, curvePath } from '../../preview/easing';
import { keyedPropertyInfo, shownValue } from '../../keyframes/properties';
import { useKeyframeStore, type KeyframeFocus } from '../../keyframes/keyframeStore';
import { useTimeline } from '../context';
import { keyframeMenuPosition } from '../KeyframeMenu';
import { rowOf } from '../keyframeEdits';
import { head } from '../constants';
import { keyframeRowHeight, type KeyframeRows } from './layout';
import { graphPath, topSpeed, valueRange, valueY } from './graph';
import { useKeyframeLaneDrag, type LaneDrag } from './useKeyframeLaneDrag';

type Press = (e: React.PointerEvent, drag: LaneDrag) => void;
type RowProps = {
  clip: Clip;
  property: KeyedProperty;
  keys: Keyframe[];
  pps: number;
  focus: KeyframeFocus | null;
  press: Press;
  /** Opens the keyframe menu for the key at clip-local `at`. */
  menu: (e: React.MouseEvent, at: number) => void;
};

const isFocused = (focus: KeyframeFocus | null, row: RowProps, index: number, key = false) =>
  focus?.clipId === row.clip.id &&
  focus.property === row.property &&
  focus.index === index &&
  !!focus.key === key;

/** One bar per change, with the change's curve drawn inside it and grips at both keys. */
function Bars(row: RowProps) {
  const { keys, pps, press } = row;
  const { fps } = useTimeline();
  // Grips for keys on the clip's own edges sit just inside it, so a neighbouring
  // clip's key at the same seam stays clickable on its side.
  const edge = (key: Keyframe) => {
    const frame = Math.round(key.at * fps);
    return frame <= 0 ? 'inside-start' : frame >= row.clip.duration ? 'inside-end' : '';
  };
  return (
    <>
      {keys.slice(0, -1).map((from, index) => {
        const to = keys[index + 1];
        const curve = curveOf(from);
        const rising = to.value >= from.value;
        return (
          <div
            key={index}
            role="button"
            tabIndex={-1}
            aria-label={`${keyedPropertyInfo[row.property].label} change ${index + 1}: ${curve.name}`}
            title={`${shownValue(row.property, from.value)} → ${shownValue(row.property, to.value)} · ${curve.name}`}
            className={`keyframe-bar ${isFocused(row.focus, row, index) ? 'current' : ''}`}
            style={{ left: from.at * pps, width: Math.max(4, (to.at - from.at) * pps) }}
            onPointerDown={(e) => press(e, { kind: 'segment', index })}
            onContextMenu={(e) => row.menu(e, to.at)}
          >
            <svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
              <path
                d={curvePath(curve, 100, 20, 3, 32)}
                transform={rising ? undefined : 'translate(0 20) scale(1 -1)'}
              />
            </svg>
            {[index, index + 1].map((key) => (
              <span
                key={key}
                className={`keyframe-grip ${key === index ? 'start' : 'end'} ${edge(keys[key])}`}
                onPointerDown={(e) => press(e, { kind: 'key', index: key, segment: index })}
              />
            ))}
          </div>
        );
      })}
      {keys.length === 1 && <span className="keyframe-dot" style={{ left: keys[0].at * pps }} />}
    </>
  );
}

/** The value (or its speed) over the clip, with a draggable point at every key. */
function Graph({ mode, height, ...row }: RowProps & { mode: 'value' | 'speed'; height: number }) {
  const { scrollX, width, ppf, fps } = useTimeline();
  const { clip, keys, pps, press } = row;
  const seconds = clip.duration / fps;
  const committed = clip.props.keyframes?.[row.property] ?? keys;
  // Scaled from the committed keys, so the graph holds still while a point is dragged.
  const scale = useMemo(
    () =>
      mode === 'value'
        ? valueRange(committed, seconds)
        : { low: 0, high: topSpeed(committed, seconds) * 1.1 },
    [committed, seconds, mode],
  );
  const clipLeft = clip.start * ppf;
  const span = seconds * pps;
  const from = Math.max(0, scrollX - head - clipLeft - 40);
  const to = Math.min(span, scrollX + width - clipLeft + 40);
  const path = to > from ? graphPath(keys, { from, to, pps, height }, mode, scale) : '';
  const perPixel = (scale.high - scale.low) / (height - 14);
  return (
    <>
      <svg className={`keyframe-graph ${mode}`} style={{ width: span, height }} aria-hidden="true">
        {mode === 'speed' && path && (
          <path className="fill" d={`${path}L${to},${height}L${from},${height}Z`} />
        )}
        <path d={path} />
      </svg>
      {keys.map((key, index) => (
        <span
          key={index}
          role="button"
          tabIndex={-1}
          aria-label={`${keyedPropertyInfo[row.property].label} keyframe ${index + 1}`}
          title={shownValue(row.property, key.value)}
          className={`keyframe-point ${isFocused(row.focus, row, index, true) ? 'current' : ''}`}
          style={{
            left: key.at * pps,
            top: mode === 'value' ? valueY(key.value, height, scale) : height - 7,
          }}
          onContextMenu={(e) => row.menu(e, key.at)}
          onPointerDown={(e) =>
            press(e, {
              kind: 'point',
              index,
              valuePerPixel: mode === 'value' ? perPixel : undefined,
            })
          }
        />
      ))}
    </>
  );
}

/** One clip's keys in one property row. */
function ClipKeys({
  clip,
  property,
  view,
  locked,
  height,
}: {
  clip: Clip;
  property: KeyedProperty;
  view: KeyframeView;
  locked: boolean;
  height: number;
}) {
  const { fps, ppf, edit, onDraft, onSelected, selected, setContext } = useTimeline();
  const { focus, dragDraft } = useKeyframeStore();
  const pps = ppf * fps;
  const press = useKeyframeLaneDrag({
    clip,
    property,
    fps,
    pps,
    locked,
    edit,
    onDraft,
    onSelect: () => {
      if (selected.length !== 1 || selected[0] !== clip.id) onSelected([clip.id]);
    },
  });
  const source = dragDraft?.clipId === clip.id ? dragDraft.keys : clip.props.keyframes;
  const keys = source?.[property] ?? [];
  if (!keys.length) return null;
  const menu = (e: React.MouseEvent, at: number) => {
    e.preventDefault();
    e.stopPropagation();
    setContext({
      kind: 'keyframe',
      clipId: clip.id,
      frame: Math.round(at * fps),
      row: rowOf(property),
      ...keyframeMenuPosition(e),
    });
  };
  const row = { clip, property, keys, pps, focus, press, menu };
  return (
    <div
      className="keyframe-row-clip"
      style={{ left: clip.start * ppf, width: clip.duration * ppf }}
    >
      {view === 'bars' ? (
        <Bars {...row} />
      ) : (
        <Graph {...row} mode={view === 'speed' ? 'speed' : 'value'} height={height} />
      )}
    </div>
  );
}

function KeyframeRow({
  rows,
  property,
  view,
}: {
  rows: KeyframeRows;
  property: KeyedProperty;
  view: KeyframeView;
}) {
  const { timelineWidth } = useTimeline();
  const info = keyedPropertyInfo[property];
  const height = keyframeRowHeight(view);
  return (
    <div
      className={`keyframe-row ${view}`}
      style={{ height, '--keyframe-color': info.color } as React.CSSProperties}
    >
      <div className="keyframe-row-head" style={{ width: head }}>
        <i />
        <span>{info.label}</span>
      </div>
      <div className="keyframe-row-lane" style={{ width: timelineWidth }}>
        {rows.clips.map((clip) => (
          <ClipKeys
            key={clip.id}
            clip={clip}
            property={property}
            view={view}
            locked={rows.track.locked}
            height={height}
          />
        ))}
      </div>
    </div>
  );
}

/** Property rows under a track (Bars, Value graph and Speed graph views). */
export function KeyframeLanes({ rows, view }: { rows: KeyframeRows; view: KeyframeView }) {
  return (
    <div className="keyframe-rows" aria-label={`Keyframes on ${rows.track.name}`}>
      {rows.properties.map((property) => (
        <KeyframeRow key={property} rows={rows} property={property} view={view} />
      ))}
    </div>
  );
}
