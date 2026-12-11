import { setPropertyValue } from '../../preview/keyframes';
import { useEffect, useRef } from 'react';
import { commandFor, isTextEntry, readBindings } from '../../../shortcuts';
import type { Edit, Project, Properties } from '../../../types';
import { keyframeStore, type KeyframeFocus } from '../../keyframes/keyframeStore';
import { removeSegment } from '../../keyframes/segments';
import { linkedKeys, linkedSegments, type SegmentRef } from '../../keyframes/linked';

/** Presses here make the delete shortcuts act on the focused bar or key. */
const KEYFRAME_AREAS = '.keyframe-rows, .keyframe-panel';

/** The properties after removing one change (a bar) or, with `key`, one key (a graph point). */
function without(
  props: Properties,
  { property, index }: SegmentRef,
  key: boolean,
): Properties | null {
  const keys = props.keyframes ?? {};
  const list = keys[property] ?? [];
  if (key) {
    if (!list[index]) return null;
    const rest = list.filter((_, n) => n !== index);
    const keyframes = { ...keys, [property]: rest };
    if (!rest.length) delete keyframes[property];
    const empty = !Object.values(keyframes).some((l) => l?.length);
    const next = { ...props, keyframes: empty ? undefined : keyframes };
    if (!rest.length) setPropertyValue(next, property, list[index].value);
    return next;
  }
  if (!list[index + 1]) return null;
  const { keys: keyframes, staticValue } = removeSegment(keys, property, index);
  const next = { ...props, keyframes };
  if (staticValue !== undefined) setPropertyValue(next, property, staticValue);
  return next;
}

/** Removes the focused change or key, and the linked ones when linking is on. */
function withoutFocused(props: Properties, focus: KeyframeFocus): Properties | null {
  const self = [{ property: focus.property, index: focus.index }];
  const find = focus.key ? linkedKeys : linkedSegments;
  const refs = keyframeStore.get().linked
    ? find(props.keyframes, focus.property, focus.index)
    : self;
  if (!refs.length) return null;
  return refs.reduce<Properties | null>(
    (next, ref) => next && (without(next, ref, !!focus.key) ?? next),
    props,
  );
}

/**
 * Delete and Backspace remove the focused keyframe bar or point, but only when the
 * last press was in the keyframe rows or the Keyframes tab; elsewhere the shortcuts
 * keep deleting clips as usual.
 */
export function useFocusedKeyframeDelete(project: Project, edit: (op: Edit) => unknown) {
  const latest = useRef({ project, edit });
  latest.current = { project, edit };
  useEffect(() => keyframeStore.focus(null), [project.id]);
  useEffect(() => {
    let armed = false;
    const press = (e: PointerEvent) => {
      armed = !!(e.target as Element | null)?.closest?.(KEYFRAME_AREAS);
    };
    const key = (e: KeyboardEvent) => {
      const { focus } = keyframeStore.get();
      if (!armed || !focus || e.defaultPrevented || isTextEntry(e.target)) return;
      const action = commandFor(readBindings(), e);
      if (action !== 'delete' && action !== 'ripple_delete') return;
      const track = latest.current.project.tracks.find((t) =>
        t.clips.some((c) => c.id === focus.clipId),
      );
      const clip = track?.clips.find((c) => c.id === focus.clipId);
      const props = clip && withoutFocused(clip.props, focus);
      if (!track || !clip || !props) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // A locked track keeps its keyframes, and the key must not delete anything else.
      if (track.locked) return;
      keyframeStore.focus(null);
      void latest.current.edit({ type: 'properties', id: clip.id, props });
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('keydown', key, true);
    };
  }, []);
}
