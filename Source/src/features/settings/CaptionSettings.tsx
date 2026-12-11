import { Check } from 'lucide-react';
import { Dropdown, type DropdownOption } from '../fields/Dropdown';
import { CloudModelField, CloudServiceFields } from './CloudServiceFields';
import { LocalModelDropdown, LocalModelStatus } from './LocalModelField';
import { speechLanguages } from './speechLanguages';
import { useTranscriptionSettings, type TranscriptionControls } from './useTranscriptionSettings';

/** Chooses how auto captions turn speech into text. */
export function CaptionSettings() {
  const controls = useTranscriptionSettings();
  const { view, error, notice, busy } = controls;
  if (!view) {
    return (
      <div className="appearance-settings">
        {error ? <p role="alert">{error}</p> : <p>Loading…</p>}
      </div>
    );
  }
  const { settings } = view;
  const service = view.services.find((item) => item.id === settings.provider);
  return (
    <div className="appearance-settings caption-settings">
      <div className="speech-row">
        <div className="speech-field">
          <span>Transcribe with</span>
          <ProviderDropdown controls={controls} />
        </div>
        <div className="speech-field">
          <span>Model</span>
          {service ? (
            <CloudModelField key={service.id} service={service} controls={controls} />
          ) : (
            <LocalModelDropdown controls={controls} />
          )}
        </div>
      </div>
      {service ? (
        <CloudServiceFields key={service.id} service={service} controls={controls} />
      ) : (
        <LocalModelStatus controls={controls} />
      )}
      <div className="speech-field">
        <span>Spoken language</span>
        <Dropdown
          label="Spoken language"
          value={settings.language}
          disabled={busy}
          options={speechLanguages.map((language) => ({
            value: language.code,
            label: language.name,
          }))}
          onChange={(language) => void controls.change({ language })}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

function ProviderDropdown({ controls }: { controls: TranscriptionControls }) {
  const view = controls.view!;
  const options: DropdownOption<string>[] = [
    { value: 'local', label: 'This computer', detail: 'Offline and free', group: 'Offline' },
    ...view.services.map((service) => ({
      value: service.id,
      label: service.name,
      group: 'Cloud service (your API key)',
      meta: view.keys[service.id] ? (
        <>
          <Check size={13} /> Key saved
        </>
      ) : undefined,
    })),
  ];
  return (
    <Dropdown
      label="Transcribe with"
      value={view.settings.provider}
      options={options}
      disabled={controls.busy}
      onChange={(provider) => void controls.change({ provider })}
    />
  );
}
