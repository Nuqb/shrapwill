import { call, chooseMedia } from '../../bridge';
import { importMediaNow, prepareTemplate } from '../../services/desktop/templates';
import { retimeClip } from '../../services/desktop/speed';
import type { ActionContext } from './types';
import type { RenderPlan } from '../../types';
import { loadPresetPreview } from './loadPresetPreview';

/** Shows a library template on its own in the player, at the project's shape. */
export function previewTemplate(ctx: ActionContext, id: string, name: string) {
  return loadPresetPreview(
    ctx,
    {
      kind: 'template',
      name,
      requestId: crypto.randomUUID(),
      plan: null,
      frame: 0,
      playing: false,
    },
    () => call<RenderPlan>('preview_template', { id }),
  );
}

/** Inserts a library template as new tracks starting at `start` (one undo step). */
export async function insertTemplate(ctx: ActionContext, id: string, start = ctx.frame) {
  const { quality, notify, setPlaying, setSource, selectClips, setFrame, ref, edit } = ctx;
  setPlaying(false);
  try {
    const { retimes, ...template } = await prepareTemplate(id);
    const before = new Set(ref.current.snap.project.tracks.map((t) => t.id));
    const result = await edit({ type: 'insert_template', start, ...template });
    if (!result) return;
    // Speed ramps render through the normal retiming path, one clip at a time.
    for (const { clipId, points } of retimes)
      await retimeClip(clipId, { rate: 1, reverse: false, maintainPitch: true, points }, false);
    const added = result.project.tracks.filter((t) => !before.has(t.id));
    const mediaIds = template.assets.map((a) => a.id);
    if (mediaIds.length) void call('prepare_preview', { quality, mediaIds });
    selectClips(added.flatMap((t) => t.clips.map((c) => c.id)));
    setSource(null);
    setFrame(start);
  } catch (e) {
    notify(String(e));
  }
}

/** Replaces one clip's media with a chosen file, keeping its timing and placement. */
export async function replaceClipMedia(ctx: ActionContext, clipId: string) {
  const { quality, notify, edit } = ctx;
  try {
    const files = await chooseMedia();
    const path = Array.isArray(files) ? files[0] : files;
    if (!path) return;
    const mediaId = await importMediaNow(path, quality);
    await edit({ type: 'replace_media', id: clipId, media_id: mediaId });
  } catch (e) {
    notify(String(e));
  }
}
