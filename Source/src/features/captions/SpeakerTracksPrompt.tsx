import { useLayoutEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { matchingTracks, type DraftSpeaker } from './speakerTracks';
import { useAudition } from './useAudition';

type Props = {
  speakers: DraftSpeaker[];
  /** The unlocked text tracks a speaker's captions can go to. */
  tracks: { id: string; name: string }[];
  /** Called with speaker id to track id; speakers left out get a new track. */
  choose: (speakerTracks: Record<string, string> | null) => void;
};

/** Asks which text track each detected speaker's captions go to, before they are added. */
export function SpeakerTracksPrompt({ speakers, tracks, choose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const play = useAudition();
  const [chosen, setChosen] = useState(() => matchingTracks(speakers, tracks));
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  function pick(speaker: string, track: string) {
    const rest = Object.fromEntries(Object.entries(chosen).filter(([id]) => id !== speaker));
    setChosen(track ? { ...rest, [speaker]: track } : rest);
  }
  return (
    <dialog
      ref={dialog}
      className="track-title-dialog"
      aria-labelledby="speaker-tracks-question"
      onCancel={() => choose(null)}
    >
      <div className="track-title-sheet text-default-question speaker-tracks">
        <h2 id="speaker-tracks-question">Which track for each speaker?</h2>
        <p>Each speaker’s captions use the default text of the track you choose.</p>
        {speakers.map((speaker) => (
          <div key={speaker.id} className="speaker-track">
            <div className="caption-inline">
              <strong>{speaker.name}</strong>
              <span className="caption-hint">
                {speaker.captions === 1 ? '1 caption' : `${speaker.captions} captions`}
              </span>
              <button
                type="button"
                aria-label={`Play a sample of ${speaker.name}`}
                onClick={() => play(speaker.sample.start, speaker.sample.end)}
              >
                <Play size={13} /> Play sample
              </button>
            </div>
            <p className="caption-hint">“{speaker.sample.text}”</p>
            <select
              aria-label={`Track for ${speaker.name}`}
              value={chosen[speaker.id] ?? ''}
              onChange={(event) => pick(speaker.id, event.target.value)}
            >
              <option value="">New track “{speaker.name}”</option>
              {tracks.map((track) => (
                <option key={track.id} value={track.id}>
                  {track.name}
                </option>
              ))}
            </select>
          </div>
        ))}
        <div className="dialog-actions">
          <button type="button" onClick={() => choose(null)}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={() => choose(chosen)}>
            Add captions
          </button>
        </div>
      </div>
    </dialog>
  );
}
