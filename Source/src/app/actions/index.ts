import { type Bindings } from '../../shortcuts';
import type { FilterPreset } from '../../features/library/presets';
import type { ActionContext } from './types';
import { updatePresetTuning, type PresetTuning } from './presetTuning';
import {
  create,
  recoverProject,
  discardRecovery,
  chooseProjectLocation,
  applyProjectDetails,
} from './project';
import {
  addMedia,
  addContentMedia,
  addTitle,
  addSticker,
  addEffectLayer,
  relink,
  previewAsset,
} from './media';
import type { ContentLibraryEntry } from '../../services/desktop/contentLibrary';
import type { Preset } from '../../services/desktop/captions';
import { insertTemplate, previewTemplate, replaceClipMedia } from './templates';
import { applyVideoEffect } from './videoEffects';
import type { VideoEffectPreset } from '../../features/library/videoEffects';
import {
  changeQuality,
  startExport,
  exportTo,
  saveTo,
  clipboardAction,
  type ExportRequest,
} from './workspace';
import { commitShortcuts, applyTransition, applyFilter, cancelJob } from './editing';
function previewActions(ctx: ActionContext) {
  return {
    previewTitle: async (style: string | Preset) =>
      (await import('./titlePreview')).previewTitle(ctx, style),
    previewFilter: async (filter: FilterPreset) =>
      (await import('./presetPreview')).previewFilter(ctx, filter),
    previewVideoEffect: async (effect: VideoEffectPreset, category?: string) =>
      (await import('./presetPreview')).previewVideoEffect(ctx, effect, category),
    previewTransition: async (kind: string) =>
      (await import('./presetPreview')).previewTransition(ctx, kind),
    applyPreviewPreset: async () => (await import('./presetPreview')).applyPreviewPreset(ctx),
    previewContentMedia: async (entry: ContentLibraryEntry) =>
      (await import('./contentPreview')).previewContentMedia(ctx, entry),
    addPreviewedContent: async () => (await import('./contentPreview')).addPreviewedContent(ctx),
    updatePresetTuning: (key: keyof PresetTuning, value: number) =>
      updatePresetTuning(ctx, key, value),
  };
}

export function createEditorActions(ctx: ActionContext) {
  return {
    create: () => create(ctx),
    recoverProject: () => recoverProject(ctx),
    discardRecovery: () => discardRecovery(ctx),
    chooseProjectLocation: (name: string) => chooseProjectLocation(ctx, name),
    applyProjectDetails: (name: string, path: string | null) =>
      applyProjectDetails(ctx, name, path),
    addMedia: (id: string, trackId?: string, start?: number) => addMedia(ctx, id, trackId, start),
    addContentMedia: (entry: ContentLibraryEntry, trackId?: string, start?: number) =>
      addContentMedia(ctx, entry, trackId, start),
    addTitle: (style: string, start = ctx.frame, trackId?: string) =>
      addTitle(ctx, style, start, trackId),
    addSticker: (id: string, trackId?: string, start = ctx.frame) =>
      addSticker(ctx, id, start, trackId),
    insertTemplate: (id: string, start = ctx.frame) => insertTemplate(ctx, id, start),
    previewTemplate: (id: string, name: string) => previewTemplate(ctx, id, name),
    addEffectLayer: (effect: { kind: string; name: string }, trackId?: string, start = ctx.frame) =>
      addEffectLayer(ctx, effect, start, trackId),
    replaceClipMedia: (clipId: string) => replaceClipMedia(ctx, clipId),
    relink: (id: string) => relink(ctx, id),
    previewAsset: (id: string) => previewAsset(ctx, id),
    ...previewActions(ctx),
    changeQuality: (q: number) => changeQuality(ctx, q),
    startExport: (request: { title: string; replace: boolean }) => startExport(ctx, request),
    exportTo: (request: ExportRequest) => exportTo(ctx, request),
    saveTo: (path: string) => saveTo(ctx, path),
    clipboardAction: (direction: string) => clipboardAction(ctx, direction),
    commitShortcuts: (next: Bindings) => commitShortcuts(ctx, next),
    applyTransition: (kind: string) => applyTransition(ctx, kind),
    applyFilter: (effect: FilterPreset) => applyFilter(ctx, effect),
    applyVideoEffect: (effect: VideoEffectPreset) => applyVideoEffect(ctx, effect),
    cancelJob,
  };
}
export type EditorActions = ReturnType<typeof createEditorActions>;
