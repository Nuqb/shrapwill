import { useEffect, useRef } from 'react';
import { call } from '../../bridge';
import { MEDIA_ANALYSIS_VERSION, type MediaAsset } from '../../types';
import type { EditorState } from '../state/useEditorState';

/** Media whose timeline artwork predates the current filmstrip and waveform. */
export function staleArtwork(assets: MediaAsset[]) {
  return assets.filter(
    (a) =>
      !a.missing &&
      (a.kind === 'video' || a.hasAudio) &&
      (a.analysis?.version ?? 0) < MEDIA_ANALYSIS_VERSION,
  );
}

/** Regenerates outdated timeline artwork once per media file, without proxies. */
export function useMediaArtwork({ snap, quality }: Pick<EditorState, 'snap' | 'quality'>) {
  const requested = useRef(new Set<string>());
  const assets = snap.project.assets;
  useEffect(() => {
    const ids = staleArtwork(assets)
      .filter((a) => !requested.current.has(a.id + '\n' + a.path))
      .map((a) => {
        requested.current.add(a.id + '\n' + a.path);
        return a.id;
      });
    if (ids.length)
      void call('prepare_media_artwork', { quality, mediaIds: ids, skipImporting: true }).catch(
        () => {},
      );
  }, [assets, quality]);
}
