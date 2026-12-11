import { textTrack } from '../timeline/constants';
import { useState } from 'react';
import { useEditor } from '../../app/EditorContext';
import type { TitleLibrary } from '../../services/desktop/captions';
import type { Project, Track } from '../../types';
import { CaptionDialog } from './CaptionDialog';
import { Checkbox } from '../fields/Checkbox';
import { useCaptionGeneration } from './CaptionGenerationContext';
import { useTranscriptionSummary } from './useTranscriptionSummary';
import { VoiceProfiles } from './VoiceProfiles';

const identifyKey = 'shrapwill-identify-speakers';

/** Whether generation recognises saved voices and asks about new ones; remembered on this PC. */
function useIdentifySpeakers() {
  const [identify, setIdentify] = useState(() => localStorage.getItem(identifyKey) !== 'false');
  return [
    identify,
    (value: boolean) => {
      localStorage.setItem(identifyKey, String(value));
      setIdentify(value);
    },
  ] as const;
}

const perSpeakerKey = 'shrapwill-captions-per-speaker';
const eachSpeaker = 'each-speaker';

/**
 * Where the captions go: a chosen text track, a new track, or a track for each speaker.
 * Choosing a track for each speaker is remembered on this PC.
 */
function useDestination(tracks: Track[], inspected: Track | undefined) {
  const [choice, setChoice] = useState<string | undefined>(() =>
    localStorage.getItem(perSpeakerKey) === 'true' ? eachSpeaker : undefined,
  );
  const bySpeaker = choice === eachSpeaker;
  const target = bySpeaker ? undefined : tracks.find((t) => t.id === (choice ?? inspected?.id));
  return {
    value: bySpeaker ? eachSpeaker : (target?.id ?? ''),
    placement: bySpeaker ? { bySpeaker: true } : { trackId: target?.id },
    bySpeaker,
    choose(value: string) {
      localStorage.setItem(perSpeakerKey, String(value === eachSpeaker));
      setChoice(value);
    },
  };
}

function SpeechProvider() {
  const { setSettingsOpen, setSettingsSection } = useEditor();
  const summary = useTranscriptionSummary();
  if (!summary) return null;
  return (
    <p className="caption-provider">
      <span>Speech to text: {summary}</span>
      <button
        type="button"
        aria-label="Change speech-to-text provider"
        onClick={() => {
          setSettingsSection('captions');
          setSettingsOpen(true);
        }}
      >
        Change
      </button>
    </p>
  );
}

function hasSelectedAudio(p: Project, selected: string[]) {
  const picked = new Set(selected);
  const linked = new Set(
    p.tracks
      .flatMap((track) => track.clips)
      .filter((clip) => picked.has(clip.id) && clip.link)
      .map((clip) => clip.link),
  );
  return p.tracks.some(
    (track) =>
      !track.muted &&
      track.clips.some(
        (clip) =>
          clip.audioEnabled &&
          (picked.has(clip.id) || (clip.link && linked.has(clip.link))) &&
          p.assets.some((asset) => asset.id === clip.mediaId && asset.hasAudio),
      ),
  );
}

type SetupProps = {
  open: boolean;
  close: () => void;
  library: TitleLibrary | undefined;
};

export function CaptionSetup({ open, close, library }: SetupProps) {
  const { p, selected, inspectedTextTrack, settingsOpen } = useEditor();
  const generation = useCaptionGeneration();
  const [scope, setScope] = useState<'timeline' | 'selection'>('timeline');
  const tracks = p.tracks.filter((t) => !t.locked && textTrack(t));
  const destination = useDestination(tracks, inspectedTextTrack ?? undefined);
  const [profiles, setProfiles] = useState(false);
  const [identify, setIdentify] = useIdentifySpeakers();
  const [speakerCount, setSpeakerCount] = useState<number | null>(null);
  if (!open || settingsOpen) return null;
  if (profiles && library) {
    return <VoiceProfiles library={library} close={() => setProfiles(false)} />;
  }
  const hasSelectedMedia = hasSelectedAudio(p, selected);
  const selectedOnly = scope === 'selection' && hasSelectedMedia;
  function start() {
    close();
    const clips = selectedOnly ? selected : [];
    void generation.generate(clips, identify, speakerCount, destination.placement);
  }
  return (
    <CaptionDialog title="Generate captions" onClose={close}>
      <div className="caption-setup">
        <label className="form-label">
          Generate from
          <select
            value={selectedOnly ? 'selection' : 'timeline'}
            onChange={(event) =>
              setScope(event.target.value === 'selection' ? 'selection' : 'timeline')
            }
          >
            <option value="timeline">Audible timeline</option>
            <option value="selection" disabled={!hasSelectedMedia}>
              Selected clips
            </option>
          </select>
        </label>
        <label className="form-label">
          Speakers
          <select
            value={speakerCount ?? 'auto'}
            onChange={(event) =>
              setSpeakerCount(event.target.value === 'auto' ? null : Number(event.target.value))
            }
          >
            <option value="auto">Detect automatically</option>
            {[1, 2, 3, 4, 5, 6].map((count) => (
              <option key={count} value={count}>
                {count === 1 ? '1 person' : `${count} people`}
              </option>
            ))}
          </select>
        </label>
        <label className="form-label">
          Add captions to
          <select
            value={destination.value}
            onChange={(event) => destination.choose(event.target.value)}
          >
            <option value="">New caption track</option>
            <option value={eachSpeaker}>A track for each speaker</option>
            {tracks.map((track) => (
              <option key={track.id} value={track.id}>
                {track.name}
              </option>
            ))}
          </select>
        </label>
        {destination.bySpeaker && (
          <p className="caption-hint">
            When the speech has been transcribed, you choose a text track for each speaker. Their
            captions use that track’s default text.
          </p>
        )}
        <div className="caption-voice-options">
          <Checkbox className="caption-check" checked={identify} onChange={setIdentify}>
            Identify speakers with saved voices
          </Checkbox>
          <button onClick={() => setProfiles(true)} disabled={!library}>
            Voice Profiles
          </button>
        </div>
        <SpeechProvider />
        <div className="caption-setup-footer">
          <button onClick={close}>Cancel</button>
          <button
            className="primary"
            disabled={!library || generation.busy || generation.running}
            onClick={start}
          >
            Generate
          </button>
        </div>
      </div>
    </CaptionDialog>
  );
}
