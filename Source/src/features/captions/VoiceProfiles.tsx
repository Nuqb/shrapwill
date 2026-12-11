import { useState } from 'react';
import { ask } from '@tauri-apps/plugin-dialog';
import {
  editTitleLibrary,
  type TitleLibrary,
  type VoiceProfile,
} from '../../services/desktop/captions';
import { CaptionDialog } from './CaptionDialog';
import { InspectorTabs } from '../inspector/InspectorTabs';
import type { StaticTitle } from '../../types';
import { StaticTitleFields, staticTitleTabs } from './StaticTitleFields';

export function VoiceProfiles({ library, close }: { library: TitleLibrary; close: () => void }) {
  const [selected, setSelected] = useState<VoiceProfile>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function change(action: 'save' | 'delete' | 'forget') {
    if (!selected || busy) return;
    setBusy(true);
    setStatus('');
    try {
      if (action === 'delete') await remove(selected);
      else if (action === 'forget') {
        await editTitleLibrary({ type: 'forget_samples', id: selected.id });
        setSelected({ ...selected, samples: 1 });
        setStatus('Learned samples cleared. The voice keeps the sample it was saved with.');
      } else {
        await editTitleLibrary({ type: 'change_profile', ...selected });
        setStatus('Voice profile saved.');
      }
    } catch (error) {
      setStatus(String(error));
    } finally {
      setBusy(false);
    }
  }
  async function remove(profile: VoiceProfile) {
    const confirmed = await ask(`Delete the saved voice profile for ${profile.name}?`, {
      title: 'Delete voice profile',
      kind: 'warning',
    });
    if (!confirmed) return;
    await editTitleLibrary({ type: 'delete_profile', id: profile.id });
    setSelected(undefined);
    setStatus('Voice profile deleted.');
  }
  return (
    <CaptionDialog
      title="Voice Profiles"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <div className="caption-dialog-body voice-profiles">
        {library.profiles.length === 0 ? (
          <p>
            No voices are saved yet. Name a speaker in the transcript, or answer “Who is this?”
            after generating captions. Voices are saved on this PC only.
          </p>
        ) : (
          <ul className="voice-profile-list" aria-label="Saved voices">
            {library.profiles.map((profile) => (
              <li key={profile.id}>
                <button
                  aria-pressed={selected?.id === profile.id}
                  disabled={busy}
                  onClick={() => {
                    setSelected(profile);
                    setStatus('');
                  }}
                >
                  <strong>{profile.name}</strong>
                  <span className="caption-hint">{sampleCount(profile)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {selected && (
          <ProfileEditor
            profile={selected}
            busy={busy}
            setProfile={setSelected}
            change={(action) => void change(action)}
          />
        )}
        {status && <p role="status">{status}</p>}
      </div>
      <div className="dialog-footer">
        <button disabled={busy} onClick={close}>
          Done
        </button>
      </div>
    </CaptionDialog>
  );
}

const sampleCount = (profile: VoiceProfile) =>
  (profile.samples ?? 1) === 1 ? '1 voice sample' : `${profile.samples} voice samples`;

type EditorProps = {
  profile: VoiceProfile;
  busy: boolean;
  setProfile: (profile: VoiceProfile) => void;
  change: (action: 'save' | 'delete' | 'forget') => void;
};

/** A voice's name and its caption text, edited in the same panel as any title. */
function ProfileEditor({ profile, busy, setProfile, change }: EditorProps) {
  const [tab, setTab] = useState(staticTitleTabs[0]);
  const setStyle = (style: StaticTitle) => setProfile({ ...profile, style });
  return (
    <section className="voice-profile-editor" aria-label={`Voice profile for ${profile.name}`}>
      <label className="form-label">
        Name
        <input
          maxLength={80}
          value={profile.name}
          onChange={(event) => setProfile({ ...profile, name: event.target.value })}
        />
      </label>
      <InspectorTabs
        label="Caption text for this voice"
        items={staticTitleTabs}
        value={tab}
        onChange={setTab}
      />
      <div
        className={
          'voice-profile-style inspector-surface' + (tab === 'Animation' ? ' animation-layout' : '')
        }
      >
        <StaticTitleFields
          tab={tab}
          value={profile.style}
          disabled={busy}
          setValue={setStyle}
          commit={setStyle}
        />
      </div>
      <div className="caption-inline">
        <button
          className="primary"
          disabled={busy || !profile.name.trim()}
          onClick={() => change('save')}
        >
          Save changes
        </button>
        <button disabled={busy} onClick={() => change('delete')}>
          Delete profile
        </button>
        {(profile.samples ?? 1) > 1 && (
          <button disabled={busy} onClick={() => change('forget')}>
            Forget learned samples
          </button>
        )}
      </div>
      <p className="caption-hint">
        Once its text differs from the plain caption style, this voice also appears in Titles under
        Voice Profiles.
      </p>
    </section>
  );
}
