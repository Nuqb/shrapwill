import { createMediaSource } from '../../features/preview/mediaSource';
import { call, chooseMedia } from '../../bridge';
import { importSticker } from '../../services/desktop/stickers';
import {
  addContentMedia as requestContentMedia,
  type ContentLibraryEntry,
} from '../../services/desktop/contentLibrary';
import type { Project } from '../../types';
import type { ActionContext } from './types';
import type { Edit } from '../../types';
import { isPackTitleStyle, packTitleByStyle } from '../../features/library/packTitles';
import { getTitleLibrary, insertable } from '../../services/desktop/captions';
export async function addMedia(ctx: ActionContext, id: string, trackId?: string, start?: number) {
  const a = ctx.p.assets.find((a) => a.id === id);
  if (!a) return;
  if (a.missing) {
    await relink(ctx, id);
    return;
  }
  await insertMedia(ctx, ctx.p, id, { trackId, start });
}
/** Adds a content-library file to project media, then places it like imported media. */
export async function addContentMedia(
  ctx: ActionContext,
  entry: ContentLibraryEntry,
  trackId?: string,
  start?: number,
) {
  try {
    const { assetId, snapshot } = await requestContentMedia(entry, ctx.quality);
    ctx.update(snapshot);
    await insertMedia(ctx, snapshot.project, assetId, { trackId, start });
  } catch (e) {
    ctx.notify(String(e));
  }
}
type Placement = { trackId?: string; start?: number };
async function insertMedia(
  ctx: ActionContext,
  p: Project,
  id: string,
  { trackId, start }: Placement,
) {
  const { tab, frame, setFrame, setSource, selectClips, edit } = ctx;
  const a = p.assets.find((a) => a.id === id);
  if (!a) return;
  const kind = tab === 'Audio' || a.kind === 'audio' ? 'audio' : 'video';
  let t = trackId
    ? p.tracks.find((t) => t.id === trackId)
    : p.magneticTimeline && kind === 'video'
      ? [...p.tracks].reverse().find((t) => t.kind === 'video')
      : p.tracks.find((t) => t.kind === kind && !t.locked);
  if (!t) {
    const s = await edit({ type: 'add_track', kind });
    t = s?.project.tracks.find((t) => t.kind === kind && !t.locked);
  }
  if (!t) return;
  const s = await edit({
    type: 'add_clip',
    media_id: id,
    track_id: t.id,
    start: start ?? Math.max(frame, ...t.clips.map((c) => c.start + c.duration)),
  });
  const added = s?.project.tracks.find((x) => x.id === t!.id)?.clips.at(-1);
  if (added) {
    selectClips([added.id]);
    setSource(null);
    // A drop chose its own position; leave the playhead (and the view) where it was.
    if (start === undefined) setFrame(added.start);
  }
}
/** The edit adding a title style; undefined for a pack title that cannot be drawn. */
export async function addTitleEdit(
  style: string,
  track_id: string,
  start: number,
): Promise<Edit | undefined> {
  if (style.startsWith('custom:')) {
    const library = await getTitleLibrary();
    const preset = library.presets.find(
      (item) => insertable(item) && 'custom:' + item.id === style,
    );
    return preset ? { type: 'add_custom_title', track_id, start, preset: preset.value } : undefined;
  }
  if (!isPackTitleStyle(style)) return { type: 'add_title', track_id, start, style };
  const template = packTitleByStyle(style)?.template;
  return template ? { type: 'add_template_title', track_id, start, template } : undefined;
}
export async function addTitle(
  ctx: ActionContext,
  style: string,
  start = ctx.frame,
  trackId?: string,
) {
  const { setFrame, setPlaying, setSource, selectedTracks, selectClips, p, ref, edit } = ctx;
  setPlaying(false);
  setSource(null);
  const before = new Set(ref.current.snap.project.tracks.flatMap((t) => t.clips.map((c) => c.id)));
  const main = [...p.tracks].reverse().find((t) => t.kind === 'video');
  const preferred =
    selectedTracks.length === 1
      ? p.tracks.find(
          (t) =>
            t.id === selectedTracks[0] &&
            (t.kind === 'text' || (t.kind === 'video' && !t.locked && t.id !== main?.id)),
        )
      : undefined;
  // Quick Text normally finds a free overlay lane. An explicitly selected text track takes priority.
  const destination =
    trackId === '' && ctx.inspectedTextTrack
      ? ctx.inspectedTextTrack.id
      : (trackId ?? preferred?.id ?? '');
  const request = await addTitleEdit(style, destination, start).catch((error) => {
    ctx.notify(String(error));
    return undefined;
  });
  if (!request) {
    ctx.notify('This title is not available.');
    return;
  }
  const result = await edit(request);
  const c = result?.project.tracks.flatMap((t) => t.clips).find((c) => !before.has(c.id));
  if (c) {
    selectClips([c.id]);
    setSource(null);
    setFrame(c.start);
  }
}
/** Imports a library sticker and places it on a Stickers overlay track (or the drop track). */
export async function addSticker(
  ctx: ActionContext,
  id: string,
  start = ctx.frame,
  trackId?: string,
) {
  const { quality, notify, setPlaying, setSource, selectClips, setFrame, ref, edit } = ctx;
  setPlaying(false);
  try {
    const mediaId = await importSticker(id, quality);
    const before = new Set(
      ref.current.snap.project.tracks.flatMap((t) => t.clips.map((c) => c.id)),
    );
    const result = await edit({
      type: 'add_sticker',
      media_id: mediaId,
      track_id: trackId ?? '',
      start,
    });
    const c = result?.project.tracks.flatMap((t) => t.clips).find((c) => !before.has(c.id));
    if (c) {
      selectClips([c.id]);
      setSource(null);
      setFrame(c.start);
    }
  } catch (e) {
    notify(String(e));
  }
}
export async function relink(ctx: ActionContext, id: string) {
  const { quality, notify } = ctx;
  try {
    const files = await chooseMedia();
    const path = Array.isArray(files) ? files[0] : files;
    if (path) await call('relink_media', { mediaId: id, path, quality });
  } catch (e) {
    notify(String(e));
  }
}
export function previewAsset(ctx: ActionContext, id: string) {
  const { setPlaying, setSource, p } = ctx;
  const a = p.assets.find((a) => a.id === id);
  if (a) {
    if (a.missing) {
      void relink(ctx, id);
      return;
    }
    setPlaying(false);
    setSource(createMediaSource(a, p.fps));
  }
}

/** Adds an effect layer (an effect applied to everything below it) at `start`. */
export async function addEffectLayer(
  ctx: ActionContext,
  effect: { kind: string; name: string },
  start = ctx.frame,
  trackId?: string,
) {
  const { setPlaying, setSource, selectClips, setFrame, ref, edit } = ctx;
  setPlaying(false);
  const before = new Set(ref.current.snap.project.tracks.flatMap((t) => t.clips.map((c) => c.id)));
  const result = await edit({
    type: 'add_effect_layer',
    effect: effect.kind,
    name: effect.name,
    track_id: trackId ?? '',
    start,
  });
  const c = result?.project.tracks.flatMap((t) => t.clips).find((c) => !before.has(c.id));
  if (c) {
    selectClips([c.id]);
    setSource(null);
    setFrame(c.start);
  }
}
