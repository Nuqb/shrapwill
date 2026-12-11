import { TitleLayout } from './TitleLayout';
import { TitleBezierPath, TitleShape } from './TitlePaths';
import { TitlePerspective } from './TitlePerspective';
import { formatOf, titleFormatDefaults, withFormat } from './titleFormat';
import { ColorField, TitleSection, TitleSlider, applyTitle, type TitleForm } from './TitleFields';

export function TitleStyleSections({ form }: { form: TitleForm }) {
  return (
    <>
      <TitlePerspective form={form} />
      <TitleLayout form={form} />
      <TitlePaintAndPath form={form} />
    </>
  );
}

export function TitlePaintAndPath({ form }: { form: TitleForm }) {
  return (
    <>
      <BackgroundSection form={form} />
      <OutlineSection form={form} />
      <ShadowSection form={form} />
      <TitleShape form={form} />
      <GlowSection form={form} />
      <TitleBezierPath form={form} />
    </>
  );
}

function BackgroundSection({ form }: { form: TitleForm }) {
  const { background } = formatOf(form.title);
  const set = (patch: Partial<typeof background>) => withFormat(form.title, { background: patch });
  return (
    <TitleSection
      title="Background"
      enabled={background.enabled}
      onToggle={(enabled) => applyTitle(form, set({ enabled }))}
      onReset={() =>
        applyTitle(form, set({ ...titleFormatDefaults.background, enabled: background.enabled }))
      }
      disabled={form.disabled}
    >
      <ColorField
        label="Color"
        value={background.color}
        opacity={background.opacity}
        disabled={form.disabled}
        onChange={(color, opacity) => form.onChange(set({ color, opacity }))}
        onCommit={(color, opacity) => form.onCommit(set({ color, opacity }))}
      />
      <TitleSlider
        form={form}
        label="Opacity"
        value={background.opacity * 100}
        limits={[0, 100, 1]}
        unit=" %"
        update={(percent) => set({ opacity: percent / 100 })}
      />
      <TitleSlider
        form={form}
        label="Corner radius"
        value={background.radius}
        limits={[0, 100, 1]}
        update={(radius) => set({ radius })}
      />
      <TitleSlider
        form={form}
        label="Spread"
        value={background.spread}
        limits={[0, 100, 1]}
        update={(spread) => set({ spread })}
      />
    </TitleSection>
  );
}

function OutlineSection({ form }: { form: TitleForm }) {
  const { outline } = formatOf(form.title);
  const set = (patch: Partial<typeof outline>) => withFormat(form.title, { outline: patch });
  return (
    <TitleSection
      title="Outline"
      enabled={outline.enabled}
      onToggle={(enabled) => applyTitle(form, set({ enabled }))}
      onReset={() =>
        applyTitle(form, set({ ...titleFormatDefaults.outline, enabled: outline.enabled }))
      }
      disabled={form.disabled}
    >
      <ColorField
        label="Color"
        value={outline.color}
        opacity={outline.opacity}
        disabled={form.disabled}
        onChange={(color, opacity) => form.onChange(set({ color, opacity }))}
        onCommit={(color, opacity) => form.onCommit(set({ color, opacity }))}
      />
      <TitleSlider
        form={form}
        label="Thickness"
        value={outline.width}
        limits={[0, 40, 1]}
        update={(width) => set({ width })}
      />
      <TitleSlider
        form={form}
        label="Opacity"
        value={outline.opacity * 100}
        limits={[0, 100, 1]}
        unit=" %"
        update={(percent) => set({ opacity: percent / 100 })}
      />
      <TitleSlider
        form={form}
        label="Blur"
        value={outline.blur}
        limits={[0, 60, 1]}
        update={(blur) => set({ blur })}
      />
    </TitleSection>
  );
}

function GlowSection({ form }: { form: TitleForm }) {
  const { glow } = formatOf(form.title);
  const set = (patch: Partial<typeof glow>) => withFormat(form.title, { glow: patch });
  return (
    <TitleSection
      title="Glow"
      enabled={glow.enabled}
      disabled={form.disabled}
      onToggle={(enabled) => applyTitle(form, set({ enabled }))}
      onReset={() => applyTitle(form, set({ ...titleFormatDefaults.glow, enabled: glow.enabled }))}
    >
      <ColorField
        label="Color"
        value={glow.color}
        disabled={form.disabled}
        onChange={(color) => form.onChange(set({ color }))}
        onCommit={(color) => form.onCommit(set({ color }))}
      />
      <TitleSlider
        form={form}
        label="Intensity"
        value={glow.intensity * 100}
        limits={[0, 100, 1]}
        unit=" %"
        update={(percent) => set({ intensity: percent / 100 })}
      />
      <TitleSlider
        form={form}
        label="Range"
        value={glow.range}
        limits={[0, 100, 1]}
        update={(range) => set({ range })}
      />
    </TitleSection>
  );
}

function ShadowSection({ form }: { form: TitleForm }) {
  const { shadow } = formatOf(form.title);
  const set = (patch: Partial<typeof shadow>) => withFormat(form.title, { shadow: patch });
  return (
    <TitleSection
      title="Shadow"
      enabled={shadow.enabled}
      onToggle={(enabled) => applyTitle(form, set({ enabled }))}
      onReset={() =>
        applyTitle(form, set({ ...titleFormatDefaults.shadow, enabled: shadow.enabled }))
      }
      disabled={form.disabled}
    >
      <ColorField
        label="Color"
        value={shadow.color}
        opacity={shadow.opacity}
        disabled={form.disabled}
        onChange={(color, opacity) => form.onChange(set({ color, opacity }))}
        onCommit={(color, opacity) => form.onCommit(set({ color, opacity }))}
      />
      <TitleSlider
        form={form}
        label="Opacity"
        value={shadow.opacity * 100}
        limits={[0, 100, 1]}
        unit=" %"
        update={(percent) => set({ opacity: percent / 100 })}
      />
      <TitleSlider
        form={form}
        label="Blur"
        value={shadow.blur}
        limits={[0, 60, 1]}
        update={(blur) => set({ blur })}
      />
      <TitleSlider
        form={form}
        label="Distance"
        value={shadow.distance}
        limits={[0, 100, 1]}
        update={(distance) => set({ distance })}
      />
      <TitleSlider
        form={form}
        label="Angle"
        value={shadow.angle}
        limits={[-180, 180, 1]}
        unit="°"
        update={(angle) => set({ angle })}
      />
    </TitleSection>
  );
}
