import { Download } from 'lucide-react';
import { Dropdown, type DropdownOption } from '../fields/Dropdown';
import type { TranscriptionControls } from './useTranscriptionSettings';
import type { SpeechModel } from '../../services/desktop/transcription';

const size = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;

/** Picks the local Whisper model. Choosing one that isn't downloaded starts its download. */
export function LocalModelDropdown({ controls }: { controls: TranscriptionControls }) {
  const { view, downloads, busy } = controls;
  if (!view) return null;
  const options = view.models.map(
    (model): DropdownOption<string> => ({
      value: model.id,
      label: model.name,
      detail: model.description,
      meta: <ModelState model={model} progress={downloads[model.id]?.progress} />,
    }),
  );
  return (
    <Dropdown
      label="Model"
      value={view.settings.localModel}
      options={options}
      disabled={busy}
      onChange={(id) => {
        const model = view.models.find((item) => item.id === id);
        if (model?.installed) void controls.change({ localModel: id });
        else if (model && !model.downloading && !downloads[id]) void controls.download(id);
      }}
    />
  );
}

function ModelState({ model, progress }: { model: SpeechModel; progress?: number }) {
  if (model.builtIn) return <>Included</>;
  if (progress !== undefined) return <>{Math.round(progress * 100)}%</>;
  if (model.downloading) return <>Downloading</>;
  if (model.installed) return <>Downloaded</>;
  return (
    <>
      <Download size={13} /> {size(model.size)}
    </>
  );
}

/** Download progress, or a way to remove the chosen model's download. */
export function LocalModelStatus({ controls }: { controls: TranscriptionControls }) {
  const { view, downloads, busy } = controls;
  if (!view) return null;
  const active = Object.entries(downloads);
  if (active.length) {
    return (
      <div className="speech-status">
        {active.map(([id, download]) => {
          const name = view.models.find((model) => model.id === id)?.name ?? id;
          return (
            <div key={id} className="speech-download">
              <span>Downloading {name}. It will be used when the download finishes.</span>
              <progress max={1} value={download.progress} aria-label={`Downloading ${name}`} />
              <button type="button" onClick={() => controls.cancelDownload(id)}>
                Cancel
              </button>
            </div>
          );
        })}
      </div>
    );
  }
  const chosen = view.models.find((model) => model.id === view.settings.localModel);
  if (!chosen || chosen.builtIn) return null;
  return (
    <div className="speech-status">
      <button
        type="button"
        className="speech-link"
        disabled={busy}
        onClick={() => void controls.deleteModel(chosen.id)}
      >
        Remove the {chosen.name} download ({size(chosen.size)})
      </button>
    </div>
  );
}
