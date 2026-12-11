import {
  defaults,
  fpsOf,
  type FrameRate,
  type LibraryPreview,
  type MediaAsset,
  type PreviewSource,
} from '../../types';

type MediaSource = Extract<PreviewSource, { kind: 'media' }>;
/** What the player needs to show one file on its own. */
type SourceMedia = {
  id: string;
  name: string;
  kind: MediaAsset['kind'];
  path: string;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
};

export function sourceFor(media: SourceMedia, fps: FrameRate): MediaSource {
  const duration = Math.max(1, Math.ceil(media.duration * fpsOf(fps)));
  return {
    kind: 'media',
    mediaKind: media.kind,
    mediaId: media.id,
    name: media.name,
    path: media.path,
    requestId: crypto.randomUUID(),
    frame: 0,
    playing: media.kind !== 'image',
    plan: {
      width: media.width || 1280,
      height: media.height || 720,
      fps,
      duration,
      clips: [
        {
          clip: {
            id: `source-${media.id}`,
            mediaId: media.id,
            name: media.name,
            start: 0,
            duration,
            sourceIn: 0,
            link: null,
            audioEnabled: media.hasAudio,
            props: { ...defaults },
            title: null,
            transition: null,
          },
          trackId: 'source-preview',
          kind: media.kind === 'audio' ? 'audio' : 'video',
          source: media.path,
          width: media.width,
          height: media.height,
          audible: media.hasAudio,
          previewReady: true,
        },
      ],
    },
  };
}
export function createMediaSource(asset: MediaAsset, fps: FrameRate): MediaSource {
  return sourceFor({ ...asset, path: asset.previewPath || asset.path }, fps);
}
/** A content-library file played straight from the content pack, before it is project media. */
export function createLibrarySource(
  media: Omit<SourceMedia, 'width' | 'height'>,
  library: LibraryPreview,
  fps: FrameRate,
): MediaSource {
  return { ...sourceFor({ ...media, width: 0, height: 0 }, fps), library };
}
export function refreshMediaSource(source: MediaSource, asset: MediaAsset): MediaSource {
  const path = asset.previewPath || asset.path;
  if (source.path === path) return source;
  return {
    ...source,
    path,
    plan: { ...source.plan, clips: source.plan.clips.map((clip) => ({ ...clip, source: path })) },
  };
}
