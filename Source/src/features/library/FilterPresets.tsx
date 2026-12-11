import { useLibraryActions } from './LibraryActionsContext';
import { filterPresets } from './presets';
import { PresetCollection } from './PresetCollection';
import { FilterThumbnail } from './FilterThumbnail';
import { memo, useMemo } from 'react';
import { Plus } from 'lucide-react';
import { useLibraryDrag } from '../libraryDrag/LibraryDragProvider';
export const FilterPresetCard = memo(function FilterPresetCard({
  effect,
}: {
  effect: (typeof filterPresets)[number];
}) {
  const { applyFilter, previewFilter, presetTuning, addEffectLayer } = useLibraryActions();
  const drag = useLibraryDrag();
  const original = effect.originalFilter;
  const settings = useMemo(
    () => ({ ...effect, filterStrength: presetTuning.filterStrength }),
    [effect, presetTuning.filterStrength],
  );
  return (
    <button
      className="preset-card filter-preset"
      key={effect.name}
      onClick={() => void previewFilter(effect)}
      onDoubleClick={() => applyFilter(effect)}
      onClickCapture={drag.captureClick}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (!original || (e.target as Element).closest('.add-media')) return;
        drag.start(e, {
          type: 'effect',
          id: original,
          name: effect.name,
          kind: 'video',
          duration: 5,
        });
      }}
      title={effect.description}
    >
      <div className="preset-art">
        <FilterThumbnail effect={settings} />
      </div>
      {original && (
        <span
          role="button"
          tabIndex={0}
          className="add-media"
          aria-label={`Add ${effect.name} as a filter clip`}
          title="Add as a filter clip"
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
const filterId = (effect: (typeof filterPresets)[number]) => effect.originalFilter || effect.name;
const renderFilter = (effect: (typeof filterPresets)[number]) => (
  <FilterPresetCard key={effect.name} effect={effect} />
);
export function FilterPresets() {
  return <PresetCollection items={filterPresets} itemId={filterId} renderItem={renderFilter} />;
}
