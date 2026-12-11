import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Scan,
} from 'lucide-react';
import { TitleSection, applyTitle, type TitleForm } from './TitleFields';
import { formatOf, withFormat } from './titleFormat';
import { NumberField } from '../../fields/NumberField';

const columns = ['left', 'center', 'right'] as const;
const rows = [
  { anchor: 'top', icons: [ArrowUpLeft, ArrowUp, ArrowUpRight] },
  { anchor: 'middle', icons: [ArrowLeft, Scan, ArrowRight] },
  { anchor: 'bottom', icons: [ArrowDownLeft, ArrowDown, ArrowDownRight] },
] as const;

// The renderer stores line height in em. The panel shows the adjustment to its 1.2em baseline.
const normalLineHeightPercent = 120;

function SpacingInput({
  label,
  value,
  limits,
  form,
  update,
  hint,
}: {
  label: string;
  value: number;
  limits: [number, number, number];
  form: TitleForm;
  update: (next: number) => Parameters<typeof withFormat>[1];
  hint: string;
}) {
  const [min, max, step] = limits;
  return (
    <label className="inspector-labeled-field title-layout-row">
      <span>{label}</span>
      <NumberField
        aria-label={label}
        title={hint}
        value={value}
        min={min}
        max={max}
        step={step}
        onValue={(next) => form.onChange(withFormat(form.title, update(next)))}
        onBlur={() => form.onCommit(form.title)}
      />
    </label>
  );
}

export function TitleLayout({ form }: { form: TitleForm }) {
  const format = formatOf(form.title);
  const set = (patch: Parameters<typeof withFormat>[1]) =>
    applyTitle(form, withFormat(form.title, patch));
  return (
    <TitleSection
      title="Layout Option"
      open
      disabled={form.disabled}
      onReset={() =>
        set({
          letterSpacing: null,
          lineSpacing: null,
          vertical: null,
          verticalAnchor: 'style',
          align: '',
        })
      }
    >
      <SpacingInput
        label="Letter Spacing"
        hint="Space between letters in canvas pixels"
        value={format.letterSpacing ?? 0}
        limits={[-20, 100, 1]}
        form={form}
        update={(letterSpacing) => ({ letterSpacing })}
      />
      <SpacingInput
        label="Line Height"
        hint="Extra line spacing as a percentage of font size (0 = normal)"
        value={Number(((format.lineSpacing ?? 1.2) * 100 - normalLineHeightPercent).toFixed(6))}
        limits={[-60, 280, 1]}
        form={form}
        update={(value) => ({
          lineSpacing: value === 0 ? null : (normalLineHeightPercent + value) / 100,
        })}
      />
      <TitleAlignment form={form} />
    </TitleSection>
  );
}

function TitleAlignment({ form }: { form: TitleForm }) {
  const format = formatOf(form.title);
  return (
    <div className="inspector-labeled-field title-layout-row title-anchor-row">
      <span>Alignment</span>
      <div className="title-anchor-grid" role="group" aria-label="Alignment">
        {rows.flatMap(({ anchor: row, icons }) =>
          columns.map((column, index) => {
            const Icon = icons[index];
            const label =
              row === 'middle' && column === 'center' ? 'Frame center' : `${row} ${column}`;
            return (
              <button
                key={label}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={format.align === column && format.verticalAnchor === row}
                onClick={() =>
                  form.align
                    ? form.align(column, row)
                    : applyTitle(
                        form,
                        withFormat(form.title, {
                          align: column,
                          verticalAnchor: row,
                          vertical: null,
                        }),
                      )
                }
              >
                <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            );
          }),
        )}
      </div>
    </div>
  );
}
