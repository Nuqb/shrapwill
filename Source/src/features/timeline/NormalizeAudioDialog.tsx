import { X } from 'lucide-react';
import { useMemo } from 'react';
import { overlayMotion } from '../overlays/motion';
import { useDialogFocus } from '../settings/useDialogFocus';
import {
  describeLeveling,
  levelingPlan,
  trackAudioClips,
  type LevelingRow,
} from '../audio/settings';
import { useLevelingReport } from '../audio/useLevelingReport';
import { useTimeline } from './context';

/**
 * Measures every clip with audio on the chosen tracks over time and adds volume
 * keyframes that turn loud passages down toward the track's typical level.
 */
export function NormalizeAudioDialog({ trackIds }: { trackIds: string[] }) {
  const { project, edit, setNormalizing } = useTimeline();
  const dialog = useDialogFocus();
  const clips = useMemo(() => trackAudioClips(project, trackIds), [project, trackIds]);
  const state = useLevelingReport(clips.map((c) => c.id));
  const close = () => setNormalizing(null);
  const rows = state.status === 'ready' ? levelingPlan(clips, state.report) : [];
  const target = state.status === 'ready' ? state.report.target : null;
  const audible = rows.filter((row) => row.typical !== null);
  const changed = audible.filter((row) => row.keys.length > 0);
  // Clips with the older Auto normalize switched on have it removed so it cannot fight the keyframes.
  const autoNormalized = clips.some(
    (c) => c.props.audio?.normalize && audible.some((row) => row.id === c.id),
  );
  const apply = () => {
    const levels = audible.map((row) => ({ id: row.id, keys: row.keys }));
    void edit({ type: 'level_clips_audio', levels });
    close();
  };
  return (
    <div
      ref={overlayMotion}
      className="modal-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section
        ref={dialog}
        className="dialog normalize-audio-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="normalize-audio-heading"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          close();
        }}
      >
        <div className="dialog-heading">
          <h2 id="normalize-audio-heading">Normalize audio</h2>
          <button aria-label="Close normalize audio" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {state.status === 'measuring' && (
          <p className="normalize-audio-status" role="status">
            Listening through {clips.length} clip{clips.length === 1 ? '' : 's'}…
          </p>
        )}
        {state.status === 'error' && (
          <p className="normalize-audio-status" role="alert">
            {state.error}
          </p>
        )}
        {state.status === 'ready' && (
          <>
            <p className="normalize-audio-status">
              {target === null
                ? 'These clips are silent, so there is nothing to even out.'
                : `Loud parts are turned down and very quiet parts lifted a little, toward this track's typical level (${target} LUFS). Audio near that level and pauses are left alone. Changes are added as volume keyframes you can adjust.`}
            </p>
            <LevelingRows rows={rows} />
          </>
        )}
        <div className="dialog-footer">
          <span />
          <div className="normalize-audio-actions">
            <button onClick={close}>Cancel</button>
            <button
              className="primary"
              disabled={changed.length === 0 && !autoNormalized}
              onClick={apply}
            >
              {changed.length > 0
                ? `Even out ${changed.length} clip${changed.length === 1 ? '' : 's'}`
                : 'Apply'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function LevelingRows({ rows }: { rows: LevelingRow[] }) {
  return (
    <ul className="normalize-audio-list" aria-label="Clip loudness">
      {rows.map((row) => (
        <li key={row.id}>
          <span className="normalize-audio-name">{row.name}</span>
          <span className="normalize-audio-level">
            {row.typical === null ? '—' : `${row.typical.toFixed(1)} LUFS`}
          </span>
          <span className="normalize-audio-change" data-direction={direction(row)}>
            {describeLeveling(row)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function direction(row: LevelingRow) {
  if (row.cut <= -1) return 'down';
  return row.lift >= 1 ? 'up' : 'none';
}
