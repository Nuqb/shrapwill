import { FavoriteCard, FavoriteToggle, useInspectorFavorites } from '../library/Favorites';
import { Ban, SlidersHorizontal } from 'lucide-react';
import { compareLabels } from '../../displayOrder';
import ramps from '../library/catalog/speed-ramps.json';
import type { useSpeedControls } from './useSpeedControls';
import { NumberField } from '../fields/NumberField';
import { detailsMotion } from '../motion/expandCollapse';
type Controls = ReturnType<typeof useSpeedControls>;
export function SpeedRampPresets({ controls: c }: { controls: Controls }) {
  const { favorites, active, toggle } = useInspectorFavorites();
  const options = ['None', 'Customize', ...ramps.map((ramp) => ramp.name).sort(compareLabels)];
  return (
    <>
      <FavoriteToggle active={active} toggle={toggle} />
      <div className="speed-preset-grid" role="radiogroup" aria-label="Ramp preset">
        {options
          .filter((name) => !active || favorites.has('speed:' + name))
          .map((name) => {
            const preset = ramps.find((r) => r.name === name);
            return (
              <FavoriteCard key={name} scope={'speed'} id={preset ? name : ''} name={name}>
                <button
                  role="radio"
                  aria-checked={c.preset === name}
                  className="inspector-preset"
                  onClick={() => {
                    c.setPreset(name);
                    c.setPoints(
                      preset
                        ? preset.points.map((p) => [...p])
                        : [
                            [0, 1],
                            [1, 1],
                          ],
                    );
                    void c.apply();
                  }}
                >
                  <span className="speed-preset-art">
                    {name === 'None' ? (
                      <Ban size={30} strokeWidth={1} />
                    ) : name === 'Customize' ? (
                      <SlidersHorizontal size={30} strokeWidth={1} />
                    ) : (
                      <svg viewBox="0 0 64 48" aria-hidden="true">
                        <path className="ramp-grid" d="M4 12h56M4 24h56M4 36h56" />
                        <polyline
                          points={preset?.points
                            .map(([x, y]) => 4 + x * 56 + ',' + (41 - (y / 8) * 34))
                            .join(' ')}
                        />
                      </svg>
                    )}
                  </span>
                  <span>{name}</span>
                </button>
              </FavoriteCard>
            );
          })}
      </div>
    </>
  );
}
export function SpeedRampEditor({ controls: c }: { controls: Controls }) {
  return (
    <div className="speed-ramp-editor">
      <svg viewBox="0 0 300 110" role="img" aria-label="Speed ramp graph">
        <path className="ramp-grid" d="M0 25h300M0 55h300M0 85h300M75 0v110M150 0v110M225 0v110" />
        <polyline
          points={c.points.map(([x, y]) => x * 300 + ',' + (105 - (y / 16) * 100)).join(' ')}
        />
        {c.points.map(([x, y], i) => (
          <circle key={i} cx={x * 300} cy={105 - (y / 16) * 100} r="3" />
        ))}
      </svg>
      <details ref={detailsMotion} open={c.preset === 'Customize'}>
        <summary>Customize ramp points</summary>
        {c.points.map(([position, speed], index) => (
          <div className="speed-point" key={index}>
            <span>{index + 1}</span>
            <label>
              Source %
              <NumberField
                aria-label={'Ramp source ' + (index + 1)}
                min={0}
                max={100}
                value={position * 100}
                disabled={index === 0 || index === c.points.length - 1}
                onValue={(percent) => {
                  c.setPreset('Customize');
                  c.setPoints(c.points.map((p, i) => (i === index ? [percent / 100, p[1]] : p)));
                }}
              />
            </label>
            <label>
              Speed ×
              <NumberField
                aria-label={'Ramp speed ' + (index + 1)}
                min={0.1}
                max={16}
                step={0.1}
                value={speed}
                onValue={(rate) => {
                  c.setPreset('Customize');
                  c.setPoints(c.points.map((p, i) => (i === index ? [p[0], rate] : p)));
                }}
              />
            </label>
          </div>
        ))}
        <button
          className="inspector-action"
          disabled={c.points.length >= 16}
          onClick={() => {
            const i = c.points.length - 1;
            c.setPreset('Customize');
            c.setPoints([...c.points.slice(0, i), [(c.points[i - 1][0] + 1) / 2, 1], c.points[i]]);
            void c.apply();
          }}
        >
          Add ramp point
        </button>
      </details>
    </div>
  );
}
