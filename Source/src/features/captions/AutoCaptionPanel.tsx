import { useMemo, useState } from 'react';
import { useEditor } from '../../app/EditorContext';
import { exportCaptions, type VoiceProfile } from '../../services/desktop/captions';
import { CaptionTranscript } from './CaptionTranscript';
import { useCaptionGeneration } from './CaptionGenerationContext';
import { SpeakerPrompts } from './SpeakerPrompts';
import { captionTracks } from './transcript';
import { useAudition } from './useAudition';
import { useTitleLibrary } from './useTitleLibrary';
import { Captions } from 'lucide-react';
import { CaptionSetup } from './CaptionSetup';
import { useVoicePrompts } from './useVoicePrompts';
import { VoiceProfiles } from './VoiceProfiles';

export function ExportSrtButton() {
  const { p, notify } = useEditor();
  const [busy, setBusy] = useState(false);
  const available = p.tracks.some(
    (track) =>
      track.visible && track.clips.some((clip) => clip.title?.caption && clip.title.text.trim()),
  );
  async function save() {
    setBusy(true);
    try {
      if (await exportCaptions(p.name)) notify('Subtitle file exported.');
    } catch (error) {
      notify(String(error));
    } finally {
      setBusy(false);
    }
  }
  return available ? (
    <button disabled={busy} onClick={() => void save()}>
      Export SRT
    </button>
  ) : null;
}

export function AutoCaptionPanel() {
  const { snap } = useEditor();
  return <ProjectCaptionPanel key={snap.sessionId ?? snap.project.id} />;
}

const emptyProfiles: VoiceProfile[] = [];

function ProjectCaptionPanel() {
  const { p } = useEditor();
  const [setupOpen, setSetupOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const { library, error } = useTitleLibrary();
  const profiles = (
    <button aria-haspopup="dialog" disabled={!library} onClick={() => setProfilesOpen(true)}>
      Voice Profiles
    </button>
  );
  const generation = useCaptionGeneration();
  const tracks = useMemo(() => captionTracks(p), [p]);
  const voices = useVoicePrompts(tracks, generation.heard);
  const play = useAudition();
  const working = generation.busy || generation.running;
  return (
    <section className="preset-results caption-library-page" aria-label="Auto Captions">
      <div className="caption-panel">
        {working ? (
          <div className="caption-inline caption-job">
            <label>
              Analyzing audio
              <progress max={1} value={generation.running ? generation.progress : undefined} />
            </label>
            {generation.running && !generation.busy && (
              <button onClick={generation.cancel}>Cancel</button>
            )}
            <ExportSrtButton />
            {profiles}
          </div>
        ) : (
          <div className={tracks.length ? 'caption-inline' : 'caption-intro'}>
            {!tracks.length && (
              <>
                <Captions size={34} strokeWidth={1.5} aria-hidden="true" />
                <p>Turn timeline audio into editable captions.</p>
              </>
            )}
            <button className="primary" aria-haspopup="dialog" onClick={() => setSetupOpen(true)}>
              Generate captions
            </button>
            <ExportSrtButton />
            {profiles}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {generation.error && <p role="status">{generation.error}</p>}
      </div>
      <SpeakerPrompts
        prompts={voices.prompts}
        profiles={library?.profiles ?? []}
        busy={voices.busy}
        play={play}
        name={(prompt, answer) => void voices.name(prompt, answer)}
        dismiss={(prompt) => void voices.dismiss(prompt)}
      />
      <CaptionTranscript tracks={tracks} profiles={library?.profiles ?? emptyProfiles} />
      {profilesOpen && library && (
        <VoiceProfiles library={library} close={() => setProfilesOpen(false)} />
      )}
      <CaptionSetup open={setupOpen} close={() => setSetupOpen(false)} library={library} />
    </section>
  );
}
