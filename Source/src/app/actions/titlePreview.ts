import { call } from '../../services/desktop/client';
import { titlePresets } from '../../features/library/presets';
import { isPackTitleStyle, packTitleByStyle } from '../../features/library/packTitles';
import type { ActionContext } from './types';
import type { RenderPlan } from '../../types';
import { loadPresetPreview } from './loadPresetPreview';
import type { Preset } from '../../services/desktop/captions';

/** Name and template of a built-in or pack title style; undefined when it cannot be previewed. */
function previewable(style: string | Preset) {
  if (typeof style !== 'string') {
    const id = 'custom:' + style.id;
    return { id, name: style.name, args: { style: id, preset: style.value } };
  }
  if (isPackTitleStyle(style)) {
    const pack = packTitleByStyle(style);
    return pack?.template
      ? { id: style, name: pack.name, args: { style, template: pack.template } }
      : undefined;
  }
  const preset = titlePresets.find((preset) => preset.style === style);
  return preset ? { id: style, name: preset.name, args: { style } } : undefined;
}

export async function previewTitle(ctx: ActionContext, style: string | Preset) {
  const preset = previewable(style);
  if (!preset) return;
  ctx.setTitlePreset(preset.id);
  await loadPresetPreview(
    ctx,
    {
      kind: 'title',
      name: preset.name,
      requestId: crypto.randomUUID(),
      plan: null,
      frame: 0,
      playing: false,
    },
    () => call<RenderPlan>('preview_title', preset.args),
  );
}
