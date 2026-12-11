import { applyTitle, TitleSection, TitleSlider, type TitleForm } from './TitleFields';
import { formatOf, titleFormatDefaults, withFormat } from './titleFormat';

const shapes = [
  { kind: 'archUp', label: 'Upward arch', icon: 'M 2 14 Q 12 0 22 14' },
  { kind: 'archDown', label: 'Downward arch', icon: 'M 2 4 Q 12 18 22 4' },
  { kind: 'circle', label: 'Circle', icon: 'M 12 2 A 7 7 0 1 1 12 16 A 7 7 0 1 1 12 2' },
  { kind: 'wave', label: 'Wave', icon: 'M 2 9 Q 7 0 12 9 T 22 9' },
] as const;

export function TitleShape({ form }: { form: TitleForm }) {
  const { path } = formatOf(form.title);
  const enabled = path.kind !== 'straight' && path.kind !== 'bezier';
  const set = (patch: Partial<typeof path>) => withFormat(form.title, { path: patch });
  return (
    <TitleSection
      title="Shape"
      disabled={form.disabled}
      enabled={enabled}
      onToggle={(checked) => applyTitle(form, set({ kind: checked ? 'archUp' : 'straight' }))}
      onReset={
        enabled
          ? () => applyTitle(form, set({ strength: titleFormatDefaults.path.strength }))
          : undefined
      }
    >
      <div className="title-path-choices" role="group" aria-label="Text shape">
        {shapes.map(({ kind, label, icon }) => (
          <button
            key={kind}
            type="button"
            aria-pressed={path.kind === kind}
            onClick={() => applyTitle(form, set({ kind }))}
          >
            <svg width="24" height="18" viewBox="0 0 24 18" aria-hidden="true">
              <path d={icon} stroke="currentColor" strokeWidth="1.5" fill="none" />
            </svg>
            {label}
          </button>
        ))}
      </div>
      <TitleSlider
        form={form}
        label="Curve strength"
        value={path.strength}
        limits={[0, 100, 1]}
        unit=" %"
        update={(strength) => set({ strength })}
      />
    </TitleSection>
  );
}

export function TitleBezierPath({ form }: { form: TitleForm }) {
  const { path } = formatOf(form.title);
  const enabled = path.kind === 'bezier';
  const set = (patch: Partial<typeof path>) => withFormat(form.title, { path: patch });
  return (
    <TitleSection
      title="Bézier path"
      disabled={form.disabled}
      enabled={enabled}
      onToggle={(checked) => applyTitle(form, set({ kind: checked ? 'bezier' : 'straight' }))}
      onReset={
        enabled
          ? () => applyTitle(form, set({ ...titleFormatDefaults.path, kind: 'bezier' }))
          : undefined
      }
    >
      <TitleSlider
        form={form}
        label="Path offset"
        value={path.offset}
        limits={[0, 100, 1]}
        unit=" %"
        update={(offset) => set({ offset })}
      />
      <TitleSlider
        form={form}
        label="Curve strength"
        value={path.strength}
        limits={[0, 100, 1]}
        unit=" %"
        update={(strength) => set({ strength })}
      />
    </TitleSection>
  );
}
