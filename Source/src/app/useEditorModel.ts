import { compareNames } from '../displayOrder';
import { useMemo } from 'react';
import { useDraftMask } from '../features/preview/useDraftMask';
import type { EditorState } from './state/useEditorState';
import { textTrack } from '../features/timeline/constants';
export function useEditorModel(ctx: EditorState) {
  const { snap, tab, search, selected, jobs, draft, titleDraft, exportJob, selectedTracks } = ctx;
  const p = snap.project;
  const selectedClip =
    p.tracks.flatMap((t) => t.clips).find((c) => selected.includes(c.id)) || null;
  const selectedTrack =
    p.tracks.find((t) => selectedTracks.includes(t.id)) ||
    p.tracks.find((t) => t.clips.some((c) => c.id === selectedClip?.id));
  const inspectedTextTrack =
    selectedTracks.length === 1 && selectedTrack && textTrack(selectedTrack)
      ? selectedTrack
      : undefined;
  const activeJobs = jobs.filter((j) => j.status === 'running');
  const currentExport = jobs.find((j) => j.id === exportJob);
  const missing = p.assets.filter((a) => a.missing);
  const assets = useMemo(
    () =>
      p.assets
        .filter(
          (a) =>
            (tab !== 'Audio' || a.hasAudio) && a.name.toLowerCase().includes(search.toLowerCase()),
        )
        .sort(compareNames),
    [p.assets, tab, search],
  );
  const mask = useDraftMask(snap.render, selectedClip?.id, draft);
  const render = useMemo(
    () =>
      snap.render
        ? {
            ...snap.render,
            clips: snap.render.clips.map((rc) => {
              if (selectedClip?.id !== rc.clip.id) return rc;
              const previewTitle = titleDraft?.clipId === rc.clip.id ? titleDraft.title : undefined;
              if (!draft && !previewTitle) return rc;
              return {
                ...rc,
                draftTitle: previewTitle,
                clip: draft ? { ...rc.clip, props: mask ? { ...draft, mask } : draft } : rc.clip,
              };
            }),
          }
        : null,
    [snap.render, draft, mask, titleDraft, selectedClip?.id],
  );
  return {
    p,
    inspectedTextTrack,
    selectedClip,
    selectedTrack,
    activeJobs,
    currentExport,
    missing,
    assets,
    render,
  };
}
export type EditorModel = ReturnType<typeof useEditorModel>;
