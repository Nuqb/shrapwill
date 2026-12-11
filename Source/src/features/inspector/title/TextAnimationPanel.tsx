import { FavoriteCard, useSavedFavorites } from '../../library/Favorites';
import { useEffect, useMemo, useRef, useState } from 'react';
import { compareLabels, compareNames } from '../../../displayOrder';
import type { Properties } from '../../../types';
import { useContentLibrary } from '../../library/useContentLibrary';
import { MotionArt, withMotionMetadata } from '../MotionArt';
import { InspectorTabs } from '../InspectorTabs';
import { AnimationDuration } from '../AnimationDuration';
import { isTitleMotion } from '../../preview/animation';

type Props = {
  duration: number;
  props: Properties;
  fps: number;
  locked: boolean;
  applyTitle: (next: Properties) => Promise<unknown>;
  play?: (frame: number) => void;
};
const slots = { In: 'inPreset', Out: 'outPreset', Loop: 'loopPreset' } as const;
type Direction = keyof typeof slots;

export function TextAnimationPanel({ duration, props, fps, locked, applyTitle, play }: Props) {
  const { motions } = useContentLibrary();
  const favorites = useSavedFavorites();
  const [direction, setDirection] = useState<Direction>('In');
  const [category, setCategory] = useState('');
  const [hover, setHover] = useState<string>();
  const [framesDraft, setFramesDraft] = useState<number>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  const presets = useMemo(() => {
    return withMotionMetadata(
      motions.filter(
        (m) => isTitleMotion(m) && m.scene === 'animation_scene_' + direction.toLowerCase(),
      ),
    ).sort(compareNames);
  }, [motions, direction]);
  const present = new Set(
    presets.flatMap((p) => (p.categories?.length ? p.categories : ['Other'])),
  );
  const categories = [...present].sort(compareLabels);
  const first = { In: 'Fade&Blur', Out: 'Fade&Blur', Loop: 'Motion' }[direction];
  const selected =
    category === 'Favorites' || categories.includes(category)
      ? category
      : categories.includes(first)
        ? first
        : categories[0];
  const options = presets.filter((p) =>
    selected === 'Favorites'
      ? favorites.has('motion:' + p.id)
      : (p.categories?.length ? p.categories : ['Other']).includes(selected),
  );
  const a = props.animation ?? {
    inPreset: '',
    outPreset: '',
    keyframe: '',
    frames: Math.max(1, Math.round(fps)),
  };
  const key = slots[direction];
  const stored = a[key] ?? '';
  const chosen = isTitleMotion(motions.find((m) => m.id === stored) ?? { id: stored })
    ? stored
    : '';
  async function apply(id: string, frames = a.frames, audition = true) {
    if (locked || pending.current) return;
    const token = ++request.current;
    const next = {
      ...a,
      [key]: id,
      frames,
      ...(id && direction !== 'Loop' ? { comboPreset: '' } : {}),
    };
    if (chosen !== id || frames !== a.frames) {
      pending.current = true;
      setBusy(true);
      try {
        const result = await applyTitle({
          ...props,
          animation:
            next.inPreset || next.outPreset || next.loopPreset || next.keyframe || next.comboPreset
              ? next
              : undefined,
        });
        if (!result || token !== request.current) return;
      } finally {
        pending.current = false;
        setBusy(false);
      }
    }
    const span = Math.max(1, Math.floor(Math.min(duration / 2, frames)));
    if (audition) play?.(direction === 'Out' ? duration - span : 0);
  }
  const chooseDirection = (name: string) => {
    setDirection(name as Direction);
    setCategory('');
    setFramesDraft(undefined);
    setHover(undefined);
    request.current++;
  };
  const maxFrames = Math.max(1, direction === 'Loop' ? duration : Math.floor(duration / 2));
  return (
    <div className="animation-inspector inspector-surface">
      <InspectorTabs
        label="Text animation direction"
        items={Object.keys(slots)}
        value={direction}
        onChange={chooseDirection}
      />
      <div className="animation-browser" key={'browser-' + direction}>
        <nav className="animation-preset-categories" aria-label="Text animation categories">
          {['Favorites', ...categories].map((name) => (
            <button
              key={name}
              aria-pressed={selected === name}
              onClick={() => {
                setCategory(name);
                setHover(undefined);
              }}
            >
              {name}
            </button>
          ))}
        </nav>
        <div
          className="animation-preset-grid"
          role="radiogroup"
          aria-label={direction + ' animations'}
        >
          {(selected === 'Favorites' ? options : [undefined, ...options]).map((p) => {
            const id = p?.id ?? '';
            return (
              <FavoriteCard key={id} scope={'motion'} id={id} name={p?.name ?? 'None'}>
                <button
                  className="inspector-preset"
                  role="radio"
                  aria-label={p?.name ?? 'None'}
                  aria-checked={chosen === id}
                  aria-disabled={locked || busy || !!p?.unavailable}
                  title={p?.unavailable ? p.name + ' — ' + p.unavailable : (p?.name ?? 'None')}
                  onMouseEnter={() => setHover(id)}
                  onMouseLeave={() => setHover(undefined)}
                  onFocus={() => setHover(id)}
                  onBlur={() => setHover(undefined)}
                  onClick={() => {
                    if (!p?.unavailable) void apply(id);
                  }}
                >
                  <MotionArt
                    preset={p}
                    direction={direction}
                    active={
                      hover === id && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
                    }
                  />
                  <span>{p?.name ?? 'None'}</span>
                </button>
              </FavoriteCard>
            );
          })}
        </div>
      </div>
      <AnimationDuration
        key={direction}
        fps={fps}
        frames={framesDraft ?? a.frames}
        maxFrames={Math.min(36000, maxFrames)}
        disabled={locked || busy || !chosen}
        onChange={setFramesDraft}
        onCommit={(frames) => {
          setFramesDraft(undefined);
          void apply(chosen, frames, false);
        }}
      />
    </div>
  );
}
