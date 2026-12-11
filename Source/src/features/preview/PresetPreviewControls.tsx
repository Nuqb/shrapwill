import { useEditor } from '../../app/EditorContext';
import { NumberField } from '../fields/NumberField';
export function PresetPreviewControls() {
  const { source, presetTuning, updatePresetTuning } = useEditor();
  if (source?.kind !== 'preset') return null;
  if (source.presetKind === 'transition')
    return (
      <div className="preset-preview-controls">
        <label>
          Duration{' '}
          <NumberField
            aria-label="Transition preview duration"
            min={0.25}
            max={5}
            step={0.25}
            value={presetTuning.transitionSeconds}
            onValue={(seconds) => updatePresetTuning('transitionSeconds', seconds)}
          />
          <span>seconds</span>
        </label>
      </div>
    );
  const key = source.presetKind === 'filter' ? 'filterStrength' : 'effectStrength';
  return (
    <div className="preset-preview-controls">
      <label>
        Strength{' '}
        <input
          aria-label="Preset preview strength"
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(presetTuning[key] * 100)}
          onChange={(event) => updatePresetTuning(key, Number(event.target.value) / 100)}
        />
        <NumberField
          aria-label="Preset preview strength value"
          min={0}
          max={100}
          step={1}
          value={Math.round(presetTuning[key] * 100)}
          onValue={(percent) => updatePresetTuning(key, Math.round(percent) / 100)}
        />
        <span>%</span>
      </label>
    </div>
  );
}
