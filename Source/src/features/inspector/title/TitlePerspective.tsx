import { applyTitle, TitleSection, TitleSlider, type TitleForm } from './TitleFields';
import { formatOf, titleFormatDefaults, withFormat } from './titleFormat';

const axes = [
  { axis: 'x', label: 'X rotation', max: 85 },
  { axis: 'y', label: 'Y rotation', max: 85 },
  { axis: 'z', label: 'Z rotation', max: 180 },
] as const;

export function TitlePerspective({ form }: { form: TitleForm }) {
  const { perspective } = formatOf(form.title);
  const set = (patch: Partial<typeof perspective>) =>
    withFormat(form.title, { perspective: patch });
  return (
    <TitleSection
      title="Perspective"
      disabled={form.disabled}
      enabled={perspective.enabled}
      onToggle={(enabled) => applyTitle(form, set({ enabled }))}
      onReset={() =>
        applyTitle(form, set({ ...titleFormatDefaults.perspective, enabled: perspective.enabled }))
      }
    >
      {axes.map(({ axis, label, max }) => (
        <TitleSlider
          key={axis}
          form={form}
          label={label}
          value={perspective[axis]}
          limits={[-max, max, 1]}
          unit="°"
          update={(value) => set({ [axis]: value })}
        />
      ))}
      <TitleSlider
        form={form}
        label="Perspective strength"
        value={perspective.strength}
        limits={[0, 100, 1]}
        unit=" %"
        update={(strength) => set({ strength })}
      />
      <TitleSlider
        form={form}
        label="Blur"
        value={perspective.blur}
        limits={[0, 60, 1]}
        update={(blur) => set({ blur })}
      />
    </TitleSection>
  );
}
