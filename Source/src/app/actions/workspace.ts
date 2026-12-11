import { call } from '../../bridge';
import {
  exportFileName,
  exportSettings,
  joinFolder,
  type ExportSettings,
} from '../../features/export/exportOptions';
import { durationOf, type Snapshot } from '../../types';
import type { ActionContext } from './types';
export async function changeQuality(ctx: ActionContext, q: number) {
  const { setQuality, previewPending, notify } = ctx;
  previewPending.current.clear();
  setQuality(q);
  try {
    await call('prepare_compatible_preview', { quality: q });
  } catch (e) {
    notify(String(e));
  }
}
/** How starting an export from the dialog went. */
export type ExportStart = 'started' | 'exists' | 'failed';

/**
 * Starts an export from the dialog's choices. Returns "exists" instead when the file is
 * already there and `replace` is false, so the dialog can ask first.
 */
export async function startExport(
  ctx: ActionContext,
  request: { title: string; replace: boolean },
): Promise<ExportStart> {
  const { exportOptions: options, encoders, p, notify } = ctx;
  if (!options.folder) {
    notify('Choose a folder to save to.');
    return 'failed';
  }
  const settings = exportSettings(options, p, encoders);
  const path = joinFolder(options.folder, exportFileName(request.title, settings.format));
  const last = Math.max(0, durationOf(p) - 1);
  const still = Math.min(Math.max(0, Math.round(ctx.frame)), last);
  const frames: [number, number] | null =
    options.kind === 'image' ? [still, still + 1] : ctx.exportRange;
  try {
    if (!request.replace && (await call<boolean>('export_target_exists', { path })))
      return 'exists';
    const id = await call<string>('start_export', { path, settings, frames });
    ctx.setExportJob(id);
    return 'started';
  } catch (e) {
    notify(String(e));
    return 'failed';
  }
}
export type ExportRequest = {
  path: string;
  settings: ExportSettings;
  frames: [number, number] | null;
};
/** Starts an export to a known path without a dialog; returns the job id. */
export async function exportTo(ctx: ActionContext, request: ExportRequest) {
  const id = await call<string>('start_export', { ...request });
  ctx.setExportJob(id);
  return id;
}
/** Saves the project to a known path without a dialog. */
export async function saveTo(ctx: ActionContext, path: string) {
  await ctx.finishTitleEdits();
  ctx.update(await call<Snapshot>('save', { path }));
}
export async function clipboardAction(ctx: ActionContext, direction: string) {
  const { selectClips, setPlaying, ref, notify, update } = ctx;
  const { snap: before, selected, selectedTracks, frame } = ref.current;
  setPlaying(false);
  try {
    const result = await call<{
      snapshot: Snapshot;
      selected: string[];
    }>('clipboard', {
      direction,
      ids: selected,
      frame,
      targetTrack: direction === 'paste' && selectedTracks.length === 1 ? selectedTracks[0] : null,
    });
    update(result.snapshot);
    if (direction === 'cut') ctx.followCut(before, result.snapshot);
    if (direction !== 'copy') selectClips(result.selected);
    if (direction === 'copy') notify('Clips copied');
  } catch (e) {
    notify(String(e));
  }
}
