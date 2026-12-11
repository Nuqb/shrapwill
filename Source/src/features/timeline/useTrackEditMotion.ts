import { useLayoutEffect, useRef } from 'react';
import type { Clip, Track } from '../../types';
import { useTimeline } from './context';

const timing = { duration: 125, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' };

function animateLayout(el: HTMLElement, before: Clip, ppf: number) {
  const animation = el.animate(
    [{ left: before.start * ppf + 'px', width: Math.max(3, before.duration * ppf) + 'px' }, {}],
    timing,
  );
  return () => animation.cancel();
}

export function useTrackEditMotion(track: Track) {
  const { project, gesture, ppf } = useTimeline();
  const lane = useRef<HTMLDivElement>(null);
  const active = useRef<Array<() => void>>([]);
  useLayoutEffect(
    () => () => active.current.splice(0).forEach((stop) => stop()),
    [track, gesture, project.id],
  );
  const previous = useRef<{
    track: Track;
    projectId: string;
    ppf: number;
    gesturing: boolean;
  } | null>(null);

  useLayoutEffect(() => {
    const host = lane.current;
    if (!host) return;
    const old = previous.current;
    previous.current = { track, projectId: project.id, ppf, gesturing: !!gesture };
    if (
      !old ||
      old.track === track ||
      old.projectId !== project.id ||
      old.ppf !== ppf ||
      gesture ||
      old.gesturing ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;

    const before = new Map(old.track.clips.map((clip) => [clip.id, clip]));
    const after = new Map(track.clips.map((clip) => [clip.id, clip]));
    for (const el of host.querySelectorAll<HTMLElement>('[data-clip-id]')) {
      const id = el.dataset.clipId!;
      const from = before.get(id);
      const to = after.get(id);
      if (from && to && (from.start !== to.start || from.duration !== to.duration)) {
        active.current.push(animateLayout(el, from, ppf));
      }
    }
  }, [track, project.id, ppf, gesture]);
  return lane;
}
