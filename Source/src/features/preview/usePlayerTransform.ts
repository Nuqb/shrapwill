import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Clip, Properties } from '../../types';
import { dragPlayerTransform, startPlayerTransform, type Corner } from './playerTransformEdit';
import type { SelectionLayer } from './selectionGeometry';
import { keyframeStore } from '../keyframes/keyframeStore';
import type { PreviewInteraction } from './types';
import { playerSnapTargets, snapPlayerAxis } from './playerSnapping';

type Gesture = {
  id: number;
  clipId: string;
  x: number;
  y: number;
  scale: number;
  transform: ReturnType<typeof startPlayerTransform>;
  interaction: PreviewInteraction;
  next?: Properties;
  targets?: ReturnType<typeof playerSnapTargets>;
};

export function usePlayerTransform(
  enabled: boolean,
  selectedClipId: string | undefined,
  frame: number,
) {
  const gesture = useRef<Gesture | null>(null);
  const committing = useRef(false);
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  useEffect(() => {
    setGuides({});
    if (!enabled && gesture.current) {
      gesture.current.interaction.draft(null);
      gesture.current = null;
    }
    return () => {
      if (gesture.current) gesture.current.interaction.draft(null);
      gesture.current = null;
    };
  }, [enabled, selectedClipId, frame]);
  const start = (input: {
    event: PointerEvent<HTMLDivElement>;
    interaction: PreviewInteraction;
    scale: number;
    clip: Clip;
    layer: SelectionLayer;
    frame: number;
    fps: number;
    canvas: { width: number; height: number };
    corner?: Corner;
  }) => {
    const { event, interaction, scale, clip } = input;
    if (gesture.current || committing.current || scale <= 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = {
      id: event.pointerId,
      clipId: clip.id,
      x: event.clientX,
      y: event.clientY,
      scale,
      transform: startPlayerTransform({
        ...input,
        autoStart: keyframeStore.get().autoStart,
        curve: keyframeStore.get().defaultCurve,
      }),
      targets: input.corner ? undefined : playerSnapTargets(input.layer, input.canvas),
      interaction,
    };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return false;
    const dx = event.clientX - current.x,
      dy = event.clientY - current.y;
    if (!current.next && Math.hypot(dx, dy) < 3) return true;
    const delta = { x: dx / current.scale, y: dy / current.scale };
    if (current.targets) {
      const x = snapPlayerAxis(delta.x, current.targets.x, current.scale);
      const y = snapPlayerAxis(delta.y, current.targets.y, current.scale);
      delta.x = x.delta;
      delta.y = y.delta;
      setGuides({ x: x.percent, y: y.percent });
    }
    current.next = dragPlayerTransform(current.transform, delta);
    current.interaction.draft(current.next);
    return true;
  };
  const finish = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    gesture.current = null;
    if (!current.next) return;
    setGuides({});
    if (cancelled) {
      current.interaction.draft(null);
      return;
    }
    committing.current = true;
    const { interaction, clipId, next } = current;
    void interaction
      .commit(clipId, next)
      .catch(() => {})
      .finally(() => {
        interaction.draft(null);
        committing.current = false;
      });
  };
  return { start, move, finish, guides };
}
