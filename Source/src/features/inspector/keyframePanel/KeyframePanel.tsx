import type { Clip } from '../../../types';
import { curveOf, curvePresets, sameHandles } from '../../preview/easing';
import { keyframeStore, useKeyframeStore } from '../../keyframes/keyframeStore';
import { keyedPropertyInfo } from '../../keyframes/properties';
import type { PropertyForm } from '../InspectorFields';
import type { KeyframeCursor } from '../keyframes';
import { CurveEditor } from './CurveEditor';
import { CurveGallery } from './CurveGallery';
import { KeyframeOverview } from './KeyframeOverview';
import { MotionPreview, SegmentFields } from './SegmentFields';
import { SegmentActions, SegmentHead } from './SegmentParts';
import { focusedSegment, segmentEditor } from './segmentEditor';
import { clipCurve } from '../../keyframes/linked';

/**
 * The Keyframes tab: every keyed property of the clip, and for the focused change
 * (a bar on the timeline) its values, timing and curve.
 */
export function KeyframePanel({
  clip,
  form,
  fps,
  cursor,
}: {
  clip: Clip;
  form: PropertyForm;
  fps: number;
  cursor?: KeyframeCursor;
}) {
  const store = useKeyframeStore();
  const editor = segmentEditor(form, clip.id, fps);
  const keys = form.value.keyframes;
  const segment = focusedSegment(keys, store.focus?.clipId === clip.id ? store.focus : null);
  if (!segment)
    return (
      <KeyframeOverview
        keys={keys}
        length={clip.duration / fps}
        autoStart={store.autoStart}
        onAutoStart={keyframeStore.setAutoStart}
        clipCurve={clipCurve(keys)}
        defaultCurve={store.defaultCurve}
        disabled={form.disabled}
        onClipCurve={editor.setClipCurve}
        onOpen={(property) => {
          const list = keys?.[property] ?? [];
          const at = cursor?.at ?? 0;
          const index = list.findIndex((_, n) => n < list.length - 1 && list[n + 1].at > at);
          editor.focus(property, index < 0 ? list.length - 2 : index);
        }}
      />
    );

  const { property, index, from, to, count } = segment;
  const info = keyedPropertyInfo[property];
  const curve = curveOf(from);
  const handles = curve.handles;
  const go = (next: number) => {
    const list = keys![property]!;
    editor.focus(property, next);
    cursor?.seek(list[next].at);
  };
  const saved = !!handles && store.savedCurves.some((s) => sameHandles(s, handles));
  const isPreset = curvePresets.some((p) => sameHandles(p.handles, handles));
  return (
    <div
      className="keyframe-panel"
      style={{ '--keyframe-color': info.color } as React.CSSProperties}
    >
      <SegmentHead
        label={info.label}
        index={index}
        count={count}
        onGo={go}
        onBack={() => keyframeStore.focus(null)}
        linked={store.linked}
        reach={editor.reach(property, index)}
        onLinked={keyframeStore.setLinked}
      />
      <SegmentFields
        values={{ from: from.value, to: to.value, start: from.at, length: to.at - from.at }}
        factor={info.factor}
        unit={info.unit}
        disabled={form.disabled}
        onCommit={(change) => editor.edit(property, index, change)}
      />
      <div className="curve-stage">
        <span className="curve-name">{curve.name}</span>
        <CurveEditor
          curve={curve}
          disabled={form.disabled}
          onDraft={(next) => editor.setCurve(property, index, next, false)}
          onCommit={(next) => editor.setCurve(property, index, next)}
        />
        <MotionPreview curve={curve} color={info.color} />
      </div>
      <SegmentActions
        label={info.label}
        disabled={form.disabled}
        canSave={!!handles && !saved && !isPreset}
        single={count === 1}
        onSave={() => handles && keyframeStore.saveCurve(handles)}
        onApplyToAll={() => editor.applyToAll(property, index)}
        onReverse={() => editor.reverse(property, index)}
        onAddReverse={() => editor.placeReverse(property, index)}
        onDelete={() => editor.remove(property, index)}
      />
      <CurveGallery
        current={curve}
        saved={store.savedCurves}
        disabled={form.disabled}
        onPick={(next) => editor.setCurve(property, index, next)}
        onForget={keyframeStore.forgetCurve}
      />
    </div>
  );
}
