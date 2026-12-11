import { compareNames } from '../../displayOrder';
import { useId } from 'react';
import { ColorPicker } from '../colorPicker/ColorPicker';
import { titleInkStyle, titlePaint, withTitlePaint } from '../inspector/title/titlePaint';
import type { Preset, StaticTitle } from '../../services/desktop/captions';
import { formatOf, titleFonts, withFormat } from '../inspector/title/titleFormat';
import { NumberField } from '../fields/NumberField';
import { Checkbox } from '../fields/Checkbox';

export function CaptionStyleFields({
  value,
  onChange,
  presets = [],
}: {
  value: StaticTitle;
  onChange: (value: StaticTitle) => void;
  presets?: Preset[];
}) {
  const fonts = useId();
  const title = value.title;
  const format = formatOf(title);
  type Format = Parameters<typeof withFormat>[1];
  const update = (patch: Format) => onChange({ ...value, title: withFormat(title, patch) });
  const layerColor = ({ color, opacity }: { color: string; opacity: number }) =>
    color +
    Math.round(opacity * 255)
      .toString(16)
      .padStart(2, '0');
  const preview = {
    color: title.color,
    fontFamily: format.fontFamily,
    fontSize: `${Math.max(11, title.fontSize / 4)}px`,
    backgroundColor: format.background.enabled ? layerColor(format.background) : undefined,
    WebkitTextStroke: format.outline.enabled ? `1px ${layerColor(format.outline)}` : undefined,
    paintOrder: 'stroke fill',
  };
  return (
    <div className="caption-style">
      {presets.length > 0 && (
        <label>
          Use saved style
          <select
            value=""
            onChange={(event) => {
              const preset = presets.find((item) => item.id === event.target.value);
              if (preset) onChange(preset.value);
            }}
          >
            <option value="" disabled>
              Choose a preset
            </option>
            {[...presets].sort(compareNames).map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Font
        <input
          list={fonts}
          maxLength={80}
          value={format.fontFamily}
          placeholder="Default"
          onChange={(event) => update({ fontFamily: event.target.value })}
        />
        <datalist id={fonts}>
          {titleFonts.map((font) => (
            <option key={font} value={font} />
          ))}
        </datalist>
      </label>
      <label>
        Size
        <NumberField
          min={8}
          max={250}
          value={title.fontSize}
          onValue={(fontSize) => onChange({ ...value, title: { ...title, fontSize } })}
        />
      </label>
      <div className="title-color-field">
        <span>Text color</span>
        <ColorPicker
          label="Text color"
          value={titlePaint(title)}
          rich
          onChange={(p) => onChange({ ...value, title: withTitlePaint(title, p) })}
        />
      </div>
      <fieldset>
        <legend>Outline</legend>
        <Checkbox
          aria-label="Show outline"
          checked={format.outline.enabled}
          onChange={(enabled) => update({ outline: { enabled } })}
        />
        <ColorPicker
          label="Outline color"
          value={{ color: format.outline.color, opacity: format.outline.opacity }}
          onChange={({ color, opacity }) => update({ outline: { color, opacity } })}
        />
      </fieldset>
      <fieldset>
        <legend>Background</legend>
        <Checkbox
          aria-label="Show background"
          checked={format.background.enabled}
          onChange={(enabled) => update({ background: { enabled } })}
        />
        <ColorPicker
          label="Background color"
          value={{ color: format.background.color, opacity: format.background.opacity }}
          onChange={({ color, opacity }) => update({ background: { color, opacity } })}
        />
      </fieldset>
      <label>
        Alignment
        <select
          value={format.align || 'center'}
          onChange={(event) => update({ align: event.target.value as 'left' | 'center' | 'right' })}
        >
          <option value="left">Left</option>
          <option value="center">Center</option>
          <option value="right">Right</option>
        </select>
      </label>
      <label>
        Vertical position
        <input
          type="range"
          min={5}
          max={98}
          value={(format.vertical ?? 0.89) * 100}
          onChange={(event) => update({ vertical: event.target.valueAsNumber / 100 })}
        />
      </label>
      <span className="caption-style-preview" style={preview}>
        <span style={titleInkStyle(title)}>Caption preview</span>
      </span>
    </div>
  );
}
