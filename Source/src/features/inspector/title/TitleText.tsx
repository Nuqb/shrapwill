import { FavoriteCard, FavoriteToggle, useInspectorFavorites } from '../../library/Favorites';
import { AlignCenter, AlignLeft, AlignRight, Ban, Bold, Italic, Underline } from 'lucide-react';
import { compareNames } from '../../../displayOrder';
import lettering from './lettering.json';
import letteringImage from './lettering.png';
import {
  TITLE_TEXT_LIMIT,
  alignments,
  formatOf,
  textCases,
  titleFonts,
  withFormat,
} from './titleFormat';
import { applyTitle, type TitleForm } from './TitleFields';
import { ColorPicker } from '../../colorPicker/ColorPicker';
import { titlePaint, withTitlePaint } from './titlePaint';
import type { TitleTextCase } from '../../../types';
import { NumberField } from '../../fields/NumberField';
import { InspectorSection } from '../InspectorFields';
import { noneLook, rememberLook } from './titleLook';

const alignIcons = { left: AlignLeft, center: AlignCenter, right: AlignRight };
// The catalog's own "None" (plain) entry is replaced by the pinned None tile.
const styles = lettering
  .map((preset, index) => ({ ...preset, index }))
  .filter((preset) => preset.style !== 'plain')
  .sort(compareNames);
const presetStyles = new Set(styles.map((preset) => preset.style));

/** Layer name, text box with its character count, and core typography. */
export function TitleText({ form, name }: { form: TitleForm; name: string }) {
  const { title, disabled } = form;
  const count = Array.from(title.text).length;
  return (
    <div className="title-text-panel">
      <div className="title-layer-name" title={name}>
        {name || 'Title'}
      </div>
      <div className="title-text-box">
        <textarea
          data-project-text
          aria-label="Title text"
          value={title.text}
          disabled={disabled}
          maxLength={TITLE_TEXT_LIMIT}
          onChange={(e) => form.onChange({ ...title, text: e.target.value })}
          onBlur={(event) => form.onCommit({ ...title, text: event.currentTarget.value })}
        />
        <span className="title-char-count" aria-label="Characters used">
          {count}/{TITLE_TEXT_LIMIT}
        </span>
      </div>
      <TitleTypography form={form} />
    </div>
  );
}

export function TitleTypography({ form }: { form: TitleForm }) {
  return (
    <>
      <FontRow form={form} />
      <StyleButtons form={form} />
    </>
  );
}

function FontRow({ form }: { form: TitleForm }) {
  const { title, disabled } = form;
  const format = formatOf(title);
  const setSize = (value: number) => ({
    ...title,
    fontSize: Math.max(8, Math.min(250, Math.round(value) || 8)),
  });
  return (
    <>
      <div className="title-font-row">
        <span>Font</span>
        <select
          aria-label="Font"
          disabled={disabled}
          value={format.fontFamily}
          onChange={(e) => applyTitle(form, withFormat(title, { fontFamily: e.target.value }))}
        >
          <option value="">Style default</option>
          {titleFonts.map((font) => (
            <option key={font} value={font} style={{ fontFamily: font }}>
              {font}
            </option>
          ))}
        </select>
        <NumberField
          aria-label="Font size"
          min={8}
          max={250}
          value={title.fontSize}
          disabled={disabled}
          onValue={(size) => form.onChange(setSize(size))}
          onBlur={() => form.onCommit(title)}
        />
      </div>
      <div className="title-color-field">
        <span>Color</span>
        <ColorPicker
          rich
          label="Color"
          value={titlePaint(title)}
          disabled={disabled}
          onChange={(p) => form.onChange(withTitlePaint(title, p))}
          onCommit={(p) => form.onCommit(withTitlePaint(title, p))}
        />
      </div>
    </>
  );
}

function StyleButtons({ form }: { form: TitleForm }) {
  const { title, disabled } = form;
  const format = formatOf(title);
  const toggles = [
    { key: 'bold', label: 'Bold', Icon: Bold, on: format.bold === true },
    { key: 'italic', label: 'Italic', Icon: Italic, on: format.italic },
    { key: 'underline', label: 'Underline', Icon: Underline, on: format.underline },
  ] as const;
  return (
    <div className="title-style-buttons">
      {toggles.map(({ key, label, Icon, on }) => (
        <button
          key={key}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={on}
          disabled={disabled}
          onClick={() =>
            applyTitle(
              form,
              // Turning bold off returns to the style's own weight.
              withFormat(title, key === 'bold' ? { bold: on ? null : true } : { [key]: !on }),
            )
          }
        >
          <Icon size={14} />
        </button>
      ))}
      <select
        aria-label="Text case"
        title="Text case"
        disabled={disabled}
        value={format.textCase}
        onChange={(e) =>
          applyTitle(form, withFormat(title, { textCase: e.target.value as TitleTextCase }))
        }
      >
        {textCases.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <AlignButtons form={form} />
    </div>
  );
}

function AlignButtons({ form }: { form: TitleForm }) {
  const { align } = formatOf(form.title);
  return alignments.map(({ value, label }) => {
    const Icon = alignIcons[value];
    return (
      <button
        key={value}
        type="button"
        title={label}
        aria-label={label}
        aria-pressed={align === value}
        disabled={form.disabled}
        // Choosing the current alignment again returns to the style's own.
        onClick={() =>
          applyTitle(form, withFormat(form.title, { align: align === value ? '' : value }))
        }
      >
        <Icon size={14} />
      </button>
    );
  });
}

/** Grid of title styles; choosing one keeps the words, size and typography. */
/**
 * Lettering presets, led by None: it restores the style and color the title had
 * before presets were picked this session (or plain white if that was a preset).
 */
export function TitleStylePresets({ form, clipId }: { form: TitleForm; clipId: string }) {
  const { title, disabled } = form;
  const { favorites, active, toggle } = useInspectorFavorites();
  const restoreLook = () => {
    const look = noneLook(rememberLook(clipId, title), presetStyles);
    applyTitle(form, {
      ...title,
      style: look.style,
      color: look.color,
      format: { ...title.format, fill: look.fill, fillOpacity: look.fillOpacity },
    });
  };
  return (
    <InspectorSection title="Preset" open={false}>
      <FavoriteToggle active={active} toggle={toggle} />
      <div className="title-preset-grid" role="radiogroup" aria-label="Title style">
        <button
          type="button"
          role="radio"
          className="title-preset-swatch title-preset-none"
          aria-checked={!presetStyles.has(title.style)}
          aria-label="None"
          title="None: back to this title's earlier style"
          disabled={disabled}
          onClick={restoreLook}
        >
          <span aria-hidden="true">
            <Ban size={18} />
            <small>None</small>
          </span>
        </button>
        {styles
          .filter((p) => !active || favorites.has('lettering:' + p.style))
          .map((preset) => (
            <FavoriteCard
              key={preset.style}
              scope={'lettering'}
              id={preset.style}
              name={preset.name}
            >
              <button
                type="button"
                role="radio"
                className="title-preset-swatch"
                aria-checked={title.style === preset.style}
                aria-label={preset.name}
                title={preset.name}
                disabled={disabled}
                onClick={() => {
                  rememberLook(clipId, title);
                  applyTitle(form, {
                    ...title,
                    style: preset.style,
                    color: preset.color,
                    format: { ...title.format, fill: undefined, fillOpacity: undefined },
                  });
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    backgroundImage: `url(${letteringImage})`,
                    backgroundPosition: `${((preset.index % 16) * 100) / 15}% ${(Math.floor(preset.index / 16) * 100) / 7}%`,
                  }}
                />
              </button>
            </FavoriteCard>
          ))}
      </div>
    </InspectorSection>
  );
}
