import { FavoriteCard, useSavedFavorites } from '../library/Favorites';
import { compareLabels } from '../../displayOrder';
import { useEffect, useState } from 'react';
import type { AnimationSettings, FrameRate } from '../../types';
import { fpsOf } from '../../types';
import { animationOptions, isTitleMotion } from '../preview/animation';
import {
  keyframeAnimationCategories,
  motionAnimationCategories,
} from '../preview/animationCategories';
import { orderedCategoryItems } from '../library/presetOrdering';
import { useContentLibrary } from '../library/useContentLibrary';
import { InspectorTabs } from './InspectorTabs';
import { AnimationDuration } from './AnimationDuration';
import { MotionArt, withMotionMetadata } from './MotionArt';
import type { PropertyForm } from './InspectorFields';

export function AnimationControls({
  duration,
  fps,
  form,
  tab,
}: {
  duration: number;
  fps: FrameRate;
  form: PropertyForm;
  tab: string;
}) {
  const favorites = useSavedFavorites();
  const [direction, setDirection] = useState('In');
  const [category, setCategory] = useState('All');
  const [preview, setPreview] = useState<string | null>(null);
  const a = form.value.animation ?? { keyframe: '', inPreset: '', outPreset: '', frames: 30 };
  const combo = tab === 'Motion Presets' && direction === 'Combo';
  const key =
    tab === 'Keyframe Presets'
      ? 'keyframe'
      : combo
        ? 'comboPreset'
        : direction === 'In'
          ? 'inPreset'
          : 'outPreset';
  const { motions } = useContentLibrary();
  const scene =
    tab === 'Keyframe Presets' ? 'keyframe' : 'animation_scene_' + direction.toLowerCase();
  const scenePresets = withMotionMetadata(animationOptions(scene, motions));
  const categoryGroups =
    tab === 'Keyframe Presets'
      ? keyframeAnimationCategories(scenePresets.map((p) => p.name))
      : motionAnimationCategories(scenePresets.map((p) => p.name));
  const options =
    category === 'Favorites'
      ? scenePresets.filter((p) => favorites.has('motion:' + p.id))
      : orderedCategoryItems(scenePresets, categoryGroups, category);
  const stored = a[key] ?? '';
  const chosen = isTitleMotion(motions.find((m) => m.id === stored) ?? { id: stored })
    ? ''
    : stored;
  const missing =
    chosen && !scenePresets.some((p) => p.id === chosen) && !motions.some((m) => m.id === chosen);
  useEffect(() => {
    setCategory('All');
    setPreview(null);
  }, [tab, direction]);
  const change = (next: AnimationSettings) => {
    const props = {
      ...form.value,
      animation:
        next.keyframe || next.inPreset || next.outPreset || next.comboPreset || next.loopPreset
          ? next
          : undefined,
    };
    form.onChange(props);
    form.onCommit(props);
  };
  const presets = category === 'Favorites' ? options : [undefined, ...options];
  /** A combo replaces In and Out (and they replace it), as in the original editor. */
  const choose = (id: string) => {
    if (combo)
      return change({ ...a, comboPreset: id, ...(id ? { inPreset: '', outPreset: '' } : {}) });
    if (key === 'keyframe' || !id) return change({ ...a, [key]: id });
    return change({ ...a, [key]: id, comboPreset: '' });
  };
  const rate = fpsOf(fps);
  const durationKey = key === 'keyframe' ? 'keyframeFrames' : combo ? 'comboFrames' : 'frames';
  const maxFrames =
    durationKey === 'frames' ? Math.min(36000, Math.max(1, Math.floor(duration / 2))) : duration;
  const setDuration = (frames: number) => ({
    ...a,
    [durationKey]: durationKey !== 'frames' && frames === duration ? undefined : frames,
  });
  return (
    <div className="animation-inspector inspector-surface">
      {tab === 'Motion Presets' && (
        <InspectorTabs
          label="Motion direction"
          items={['In', 'Out', 'Combo']}
          value={direction}
          onChange={setDirection}
        />
      )}
      <div className="animation-browser" key={tab + direction}>
        <nav className="animation-preset-categories" aria-label="Animation categories">
          {[
            'All',
            'Favorites',
            ...categoryGroups.map((group) => group.name).sort(compareLabels),
          ].map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={category === name}
              onClick={() => {
                setPreview(null);
                setCategory(name);
              }}
            >
              {name}
            </button>
          ))}
        </nav>
        <div
          className={
            'animation-preset-grid ' + (tab === 'Keyframe Presets' ? 'keyframe-preset-grid' : '')
          }
          role="radiogroup"
          aria-label={tab}
        >
          {presets.map((p) => {
            const id = p?.id ?? '';
            const name = p?.name ?? 'No Motion';
            return (
              <FavoriteCard key={id} scope={'motion'} id={id} name={name}>
                <button
                  className={'inspector-preset' + (p?.unavailable ? ' unavailable' : '')}
                  role="radio"
                  aria-checked={chosen === id}
                  title={p?.unavailable ? `${name}: unavailable. ${p.unavailable}` : name}
                  disabled={form.disabled || (!!p?.unavailable && chosen !== id)}
                  onMouseEnter={() => setPreview(id)}
                  onMouseLeave={() => setPreview(null)}
                  onFocus={() => setPreview(id)}
                  onBlur={() => setPreview(null)}
                  onClick={() => {
                    if (chosen !== id) choose(id);
                    else form.onChange(form.value);
                  }}
                >
                  <MotionArt
                    preset={p}
                    direction={tab === 'Keyframe Presets' ? tab : direction}
                    active={!form.disabled && preview === id}
                  />
                  <span>{name}</span>
                </button>
              </FavoriteCard>
            );
          })}
        </div>
        {missing && (
          <p className="animation-unavailable" role="status">
            The selected motion is unavailable because the content library is not available. The
            clip plays without it until the library is restored.
          </p>
        )}
      </div>
      <AnimationDuration
        key={key}
        fps={rate}
        frames={a[durationKey] ?? duration}
        maxFrames={maxFrames}
        disabled={form.disabled || !chosen}
        onChange={(frames) => form.onChange({ ...form.value, animation: setDuration(frames) })}
        onCommit={(frames) => change(setDuration(frames))}
      />
    </div>
  );
}
