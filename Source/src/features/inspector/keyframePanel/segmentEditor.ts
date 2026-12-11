// Turns Keyframes-panel actions into property edits for the focused segment.
// Drafts go through `onChange` (live preview); finished edits through `onCommit`
// (one undo step each).
import { setPropertyValue } from '../../preview/keyframes';
import type {
  CurveHandles,
  Keyframe,
  KeyedProperty,
  KeyframeEase,
  Keyframes,
  Properties,
} from '../../../types';
import { linkedSegments, setClipCurve, type SegmentRef } from '../../keyframes/linked';
import { keyframeStore, type KeyframeFocus } from '../../keyframes/keyframeStore';
import {
  applyCurveToAll,
  editSegment,
  removeSegment,
  reverseSegment,
  segmentKeys,
  setSegmentCurve,
} from '../../keyframes/segments';
import type { PropertyForm } from '../InspectorFields';

/** The segment a focus points at; a focused last key shows the change into it. */
export function focusedSegment(keys: Keyframes | undefined, focus: KeyframeFocus | null) {
  if (!focus) return undefined;
  const count = keys?.[focus.property]?.length ?? 0;
  const index = Math.min(focus.index, count - 2);
  const segment = index >= 0 ? segmentKeys(keys, focus.property, index) : undefined;
  return segment && { ...segment, index, property: focus.property, count: count - 1 };
}

export function segmentEditor(form: PropertyForm, clipId: string, fps: number) {
  const write = (
    keyframes: Keyframes | undefined,
    commit: boolean,
    extra?: Partial<Properties>,
  ) => {
    const next = { ...form.value, ...extra, keyframes };
    if (commit) form.onCommit(next);
    else form.onChange(next);
  };
  const keys = () => form.value.keyframes ?? {};
  /** The change and, when linking is on, the changes moving with it. */
  const refs = (property: KeyedProperty, index: number) =>
    keyframeStore.get().linked ? linkedSegments(keys(), property, index) : [{ property, index }];
  const each = (
    property: KeyedProperty,
    index: number,
    change: (keys: Keyframes, ref: SegmentRef) => Keyframes | undefined,
  ) =>
    refs(property, index).reduce<Keyframes | undefined>(
      (all, ref) => change(all ?? {}, ref),
      keys(),
    );
  const focus = (property: KeyedProperty, index: number) =>
    keyframeStore.focus({ clipId, property, index });
  return {
    focus,
    /** How many properties an action on this change reaches. */
    reach: (property: KeyedProperty, index: number) => refs(property, index).length,
    setCurve(
      property: KeyedProperty,
      index: number,
      curve: Keyframe['ease'] | CurveHandles,
      commit = true,
    ) {
      write(
        each(property, index, (all, ref) => setSegmentCurve(all, ref.property, ref.index, curve)),
        commit,
      );
    },
    applyToAll: (property: KeyedProperty, index: number) =>
      write(
        each(property, index, (all, ref) => applyCurveToAll(all, ref.property, ref.index)),
        true,
      ),
    reverse: (property: KeyedProperty, index: number) =>
      write(
        each(property, index, (all, ref) => reverseSegment(all, ref.property, ref.index)),
        true,
      ),
    /** Values change this property only; timing moves the linked changes too. */
    edit(property: KeyedProperty, index: number, change: Parameters<typeof editSegment>[3]) {
      const { from, to, ...timing } = change;
      const values = editSegment(keys(), property, index, { from, to }, 1 / fps) ?? {};
      const retimed = Object.keys(timing).length
        ? refs(property, index).reduce<Keyframes | undefined>(
            (all, ref) => editSegment(all ?? {}, ref.property, ref.index, timing, 1 / fps),
            values,
          )
        : values;
      write(retimed, true);
    },
    remove(property: KeyedProperty, index: number) {
      let next: Keyframes | undefined = keys();
      const statics = { ...form.value };
      for (const ref of refs(property, index)) {
        const removed = removeSegment(next ?? {}, ref.property, ref.index);
        next = removed.keys;
        if (removed.staticValue !== undefined)
          setPropertyValue(statics, ref.property, removed.staticValue);
      }
      write(next, true, statics);
      const left = next?.[property]?.length ?? 0;
      keyframeStore.focus(
        left >= 2 ? { clipId, property, index: Math.min(index, left - 2) } : null,
      );
    },
    /** Gives every change on the clip one curve and makes it the curve for new keyframes. */
    setClipCurve(ease: KeyframeEase) {
      keyframeStore.setDefaultCurve(ease);
      if (form.value.keyframes) write(setClipCurve(form.value.keyframes, ease), true);
    },
    placeReverse: (property: KeyedProperty, index: number) =>
      keyframeStore.placeReverse({ clipId, property, index }),
  };
}
