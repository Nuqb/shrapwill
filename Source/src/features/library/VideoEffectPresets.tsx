import { memo, useCallback, useState, useMemo } from 'react';
import { PresetArt } from './art/PresetArt';
import { artworkFrame, effectSamplePath, effectPhotoUrl } from './art/effectPhotos';
import { PackCoverArt } from './art/PackCoverArt';
import { useLibraryActions } from './LibraryActionsContext';
import { PresetCollection } from './PresetCollection';
import { useLibraryDrag } from '../libraryDrag/LibraryDragProvider';
import { Plus } from 'lucide-react';
import {
  videoEffects,
  videoEffectCategories,
  neutralVideoEffects,
  effectReferenceCategory,
} from './videoEffects';
import {
  packEffectCategories,
  packVideoEffects,
  usePackPrograms,
  type PackVideoEffectPreset,
} from './packPresets';

const VideoEffectCard = memo(function VideoEffectCard({
  effect,
  category,
}: {
  effect: PackVideoEffectPreset;
  category: string;
}) {
  const { applyVideoEffect, previewVideoEffect, selectedClip, presetTuning, addEffectLayer } =
    useLibraryActions();
  const drag = useLibraryDrag();
  const original = effect.originalEffect;
  const reference = effectReferenceCategory(effect, category);
  const sample = effectSamplePath(effect, reference);
  const settings = useMemo(
    () => ({ ...effect, effectStrength: presetTuning.effectStrength }),
    [effect, presetTuning.effectStrength],
  );
  const [hovered, setHovered] = useState(false);
  const [live, setLive] = useState(false);
  const hover = (next: boolean) => {
    setHovered(next);
    if (!next) setLive(false);
  };
  const showLive = useCallback(() => setLive(true), []);
  const art = (active: boolean, onPainted?: () => void) => (
    <PresetArt
      settings={settings}
      sampleKey={sample}
      photo={effectPhotoUrl(sample)}
      stillFrame={artworkFrame(original)}
      active={active}
      onPainted={onPainted}
    />
  );
  const active =
    !!selectedClip &&
    (Object.keys(neutralVideoEffects) as (keyof typeof neutralVideoEffects)[]).every(
      (key) => (selectedClip.props[key] ?? neutralVideoEffects[key]) === settings[key],
    );
  return (
    <button
      className={`preset-card video-effect-preset ${active ? 'selected-preset' : ''}`}
      aria-pressed={active}
      onPointerEnter={() => hover(true)}
      onPointerLeave={() => hover(false)}
      onFocus={() => hover(true)}
      onBlur={() => hover(false)}
      onClick={() => void previewVideoEffect(effect, reference)}
      onDoubleClick={() => applyVideoEffect(effect)}
      onClickCapture={drag.captureClick}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if ((e.target as Element).closest('.add-media')) return;
        drag.start(e, {
          type: 'effect',
          id: original,
          effect,
          name: effect.name,
          kind: 'video',
          duration: 5,
        });
      }}
      title={effect.description}
    >
      <div className="preset-art video-effect-art">
        {effect.cover ? (
          <>
            {/* The cover stays visible until the live preview has drawn its first frame. */}
            <PackCoverArt cover={effect.cover} name={effect.name} fallback={art(false)} />
            {hovered && (
              <div className={`hover-art ${live ? 'live' : ''}`}>{art(true, showLive)}</div>
            )}
          </>
        ) : (
          art(hovered)
        )}
      </div>
      {original && (
        <span
          role="button"
          tabIndex={0}
          className="add-media"
          aria-label={`Add ${effect.name} as an effect clip`}
          title="Add as an effect clip"
          onClick={(e) => {
            e.stopPropagation();
            void addEffectLayer({ kind: original, name: effect.name });
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            e.stopPropagation();
            void addEffectLayer({ kind: original, name: effect.name });
          }}
        >
          <Plus size={13} />
        </span>
      )}
      <strong>{effect.name}</strong>
    </button>
  );
});
const effectId = (effect: PackVideoEffectPreset) => effect.originalEffect || effect.name;
const renderEffect = (effect: PackVideoEffectPreset, category: string) => (
  <VideoEffectCard effect={effect} category={category} />
);
export function VideoEffectPresets() {
  const programs = usePackPrograms();
  const { items, groups } = useMemo(() => {
    // A content-pack recipe of an effect the application already ships is not listed twice.
    const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const shipped = new Set(videoEffects.map((effect) => key(effect.name)));
    const pack = packVideoEffects(programs).filter((effect) => !shipped.has(key(effect.name)));
    return {
      items: [...videoEffects, ...pack],
      groups: [...videoEffectCategories, ...packEffectCategories(pack)],
    };
  }, [programs]);
  return (
    <>
      <PresetCollection
        items={items}
        categoryGroups={groups}
        itemId={effectId}
        renderItem={renderEffect}
      />
    </>
  );
}
