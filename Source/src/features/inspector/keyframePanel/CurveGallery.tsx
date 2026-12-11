import { FavoriteCard, FavoriteToggle, useInspectorFavorites } from '../../library/Favorites';
import { X } from 'lucide-react';
import type { CurveHandles, Keyframe } from '../../../types';
import {
  curveGroups,
  curvePath,
  curvePresets,
  sameHandles,
  type Curve,
} from '../../preview/easing';

export function CurveThumb({ curve }: { curve: Curve }) {
  return (
    <svg viewBox="0 0 44 32" aria-hidden="true">
      <path className="curve-thumb-box" d="M4,28H40M4,4H40" />
      <path className="curve-thumb-line" d={curvePath(curve, 44, 32, 4, 24)} />
    </svg>
  );
}

/** Pictures of every curve: saved curves first, then the presets by group. */
export function CurveGallery({
  current,
  saved,
  disabled,
  onPick,
  onForget,
}: {
  current: Curve;
  saved: CurveHandles[];
  disabled: boolean;
  onPick: (curve: Keyframe['ease'] | CurveHandles) => void;
  onForget: (index: number) => void;
}) {
  const { active, toggle, favorites } = useInspectorFavorites();
  const visible = (key: string) => !active || favorites.has('curve:' + key);
  const isCurrent = (curve: Curve) =>
    current.id === 'custom' ? sameHandles(curve.handles, current.handles) : curve.id === current.id;
  const button = (curve: Curve, pick: () => void, key: string) => (
    <FavoriteCard scope="curve" key={key} id={key} name={curve.name}>
      <button
        type="button"
        className={`curve-choice ${isCurrent(curve) ? 'current' : ''}`}
        aria-pressed={isCurrent(curve)}
        title={curve.name}
        disabled={disabled}
        onClick={pick}
      >
        <CurveThumb curve={curve} />
        <span>{curve.name}</span>
      </button>
    </FavoriteCard>
  );
  return (
    <div className="curve-gallery">
      <FavoriteToggle active={active} toggle={toggle} />
      {saved.some((handles) => visible(handles.join())) && (
        <section>
          <h4>My curves</h4>
          <div className="curve-grid">
            {saved.map(
              (handles, index) =>
                visible(handles.join()) && (
                  <div className="curve-saved" key={handles.join()}>
                    {button(
                      { id: 'custom', name: `Curve ${index + 1}`, handles },
                      () => onPick(handles),
                      handles.join(),
                    )}
                    <button
                      type="button"
                      className="curve-forget"
                      aria-label={`Remove curve ${index + 1}`}
                      title="Remove from My curves"
                      onClick={() => onForget(index)}
                    >
                      <X size={10} />
                    </button>
                  </div>
                ),
            )}
          </div>
        </section>
      )}
      {curveGroups
        .filter((group) => curvePresets.some((p) => p.group === group && visible(p.id || 'linear')))
        .map((group) => (
          <section key={group}>
            <h4>{group}</h4>
            <div className="curve-grid">
              {curvePresets
                .filter((preset) => preset.group === group && visible(preset.id || 'linear'))
                .map((preset) => button(preset, () => onPick(preset.id), preset.id || 'linear'))}
            </div>
          </section>
        ))}
    </div>
  );
}
