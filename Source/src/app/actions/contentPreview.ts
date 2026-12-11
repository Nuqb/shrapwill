import { createLibrarySource } from '../../features/preview/mediaSource';
import { contentLibrary, type ContentLibraryEntry } from '../../services/desktop/contentLibrary';
import { contentBlobPath, contentCoverUrl } from '../../services/desktop/contentPack';
import type { ActionContext } from './types';
import { addContentMedia } from './media';

/** Plays a library sound or music track in the player, like a preset preview. */
export async function previewContentMedia(ctx: ActionContext, entry: ContentLibraryEntry) {
  if (entry.kind !== 'audio' || entry.unavailable) return;
  const [path, art] = await Promise.all([
    contentBlobPath(entry.file),
    entry.cover ? contentCoverUrl(entry.cover) : undefined,
  ]);
  if (!path) {
    ctx.notify(`${entry.name} could not be found in the content library.`);
    return;
  }
  ctx.setPlaying(false);
  ctx.setSource(
    createLibrarySource(
      {
        id: entry.id,
        name: entry.name,
        kind: 'audio',
        path,
        duration: entry.duration,
        hasAudio: true,
      },
      { entryId: entry.id, section: entry.section, art },
      ctx.p.fps,
    ),
  );
}

/** Adds the library item shown in the player to the timeline at the playhead. */
export async function addPreviewedContent(ctx: ActionContext) {
  const source = ctx.source;
  if (source?.kind !== 'media' || !source.library) return;
  const entryId = source.library.entryId;
  const entry = contentLibrary().entries.find((e) => e.id === entryId);
  if (entry) await addContentMedia(ctx, entry);
}
