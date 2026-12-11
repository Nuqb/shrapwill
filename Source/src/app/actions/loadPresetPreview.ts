import { isRenderedSource, type RenderedPreviewSource, type RenderPlan } from '../../types';
import type { ActionContext } from './types';
import { tunePreviewPlan } from './presetTuning';

/**
 * Shows `source` once `load` provides its plan. Until then the player keeps the picture it
 * already shows (paused) instead of going blank; a newer request supersedes this one.
 */
export async function loadPresetPreview(
  ctx: ActionContext,
  source: RenderedPreviewSource,
  load: () => Promise<RenderPlan>,
) {
  const { setPlaying, setSource, notify } = ctx;
  setPlaying(false);
  setSource((current) =>
    isRenderedSource(current) && current.plan
      ? { ...source, plan: current.plan, frame: current.frame }
      : source,
  );
  const matches = (current: typeof ctx.source) =>
    isRenderedSource(current) && current.requestId === source.requestId;
  try {
    const plan = await load();
    setSource((current) =>
      matches(current) && isRenderedSource(current)
        ? { ...current, plan: tunePreviewPlan(plan, current), frame: 0, playing: true }
        : current,
    );
  } catch (error) {
    setSource((current) => (matches(current) ? null : current));
    notify(String(error));
  }
}
