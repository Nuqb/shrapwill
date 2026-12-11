import { useEffect } from 'react';
import { FolderOpen } from 'lucide-react';
import { useEditor } from '../../app/EditorContext';
import { chooseExportFolder, videosFolder } from '../../services/desktop/client';
import { Checkbox } from '../fields/Checkbox';
import { Dropdown, type DropdownOption } from '../fields/Dropdown';
import { exportDimensions } from '../projects/format';
import {
  audioBitRates,
  codecLabels,
  codecsFor,
  currentFormat,
  exportFormats,
  gpuVendor,
  hardwareEncoder,
  withFormat,
  type ExportQuality,
  type VideoCodec,
} from './exportOptions';

const codecDetails: Record<VideoCodec, string> = {
  h264: 'Plays everywhere',
  hevc: 'Smaller files',
  vp9: 'For the web',
};

/** The file name, without its extension, and the folder it is saved in. */
export function ExportDestination({
  title,
  onTitle,
  onSubmit,
}: {
  title: string;
  onTitle: (title: string) => void;
  onSubmit: () => void;
}) {
  const { exportOptions, updateExportOptions } = useEditor();
  const folder = exportOptions.folder;
  useEffect(() => {
    if (folder) return;
    void videosFolder().then((videos) => {
      if (videos) updateExportOptions({ folder: videos });
    });
  }, [folder, updateExportOptions]);
  const browse = async () => {
    const chosen = await chooseExportFolder(folder);
    if (chosen) updateExportOptions({ folder: chosen });
  };
  return (
    <div className="export-destination">
      <label className="export-field">
        <span>Title</span>
        <span className="export-title">
          <input
            value={title}
            spellCheck={false}
            onChange={(event) => onTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onSubmit();
            }}
          />
          <em>.{currentFormat(exportOptions)}</em>
        </span>
      </label>
      <div className="export-field">
        <span id="export-folder-label">Save to</span>
        <button
          type="button"
          className="export-folder"
          aria-labelledby="export-folder-label"
          title={folder}
          onClick={() => void browse()}
        >
          <span>
            <bdi>{folder || 'Choose a folder'}</bdi>
          </span>
          <FolderOpen size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function FormatField() {
  const { exportOptions, updateExportOptions } = useEditor();
  return (
    <div className="export-field">
      <span>Format</span>
      <Dropdown
        label="Format"
        value={currentFormat(exportOptions)}
        options={exportFormats[exportOptions.kind]}
        onChange={(format) => updateExportOptions(withFormat(exportOptions, format))}
      />
    </div>
  );
}

function ResolutionField() {
  const { exportOptions, updateExportOptions, p } = useEditor();
  const options = [0, 1080, 720].map((edge) => {
    const { width, height } = exportDimensions(p.width, p.height, edge);
    return {
      value: String(edge),
      label: edge ? `${edge}p` : 'Project',
      meta: `${width} × ${height}`,
    };
  });
  return (
    <div className="export-field">
      <span>Resolution</span>
      <Dropdown
        label="Resolution"
        value={String(exportOptions.resolution)}
        options={options}
        onChange={(edge) => updateExportOptions({ resolution: Number(edge) })}
      />
    </div>
  );
}

function EncoderField() {
  const { exportOptions, updateExportOptions } = useEditor();
  const options = codecsFor(currentFormat(exportOptions)).map((codec) => ({
    value: codec,
    label: codecLabels[codec],
    detail: codecDetails[codec],
  }));
  return (
    <div className="export-field">
      <span>Encoder</span>
      <Dropdown
        label="Encoder"
        value={exportOptions.codec}
        options={options}
        onChange={(codec) => updateExportOptions({ codec })}
      />
    </div>
  );
}

const qualities: DropdownOption<ExportQuality>[] = [
  { value: 'draft', label: 'Draft', detail: 'Smaller file' },
  { value: 'balanced', label: 'Balanced', detail: 'Recommended' },
  { value: 'high', label: 'High', detail: 'Best picture' },
];

/** Picture quality for video; bit rate for compressed audio; nothing to choose when lossless. */
function qualityOptions(kind: string, format: string): DropdownOption<ExportQuality>[] | null {
  if (kind !== 'audio') return qualities;
  const rates = audioBitRates(format);
  return (
    rates && qualities.map((quality, index) => ({ value: quality.value, label: rates[index] }))
  );
}

function QualityField() {
  const { exportOptions, updateExportOptions } = useEditor();
  const options = qualityOptions(exportOptions.kind, currentFormat(exportOptions));
  return (
    <div className="export-field">
      <span>Quality</span>
      <Dropdown
        label="Quality"
        value={exportOptions.quality}
        options={options ?? [{ value: exportOptions.quality, label: 'Lossless' }]}
        disabled={!options}
        onChange={(quality) => updateExportOptions({ quality })}
      />
    </div>
  );
}

function GpuField() {
  const { exportOptions, updateExportOptions, encoders } = useEditor();
  const hardware = hardwareEncoder(exportOptions.codec, encoders);
  return (
    <div className="export-gpu">
      <Checkbox
        checked={exportOptions.gpu && !!hardware}
        disabled={!hardware}
        onChange={(gpu) => updateExportOptions({ gpu })}
      >
        GPU acceleration
      </Checkbox>
      <span>
        {hardware ? gpuVendor(hardware) : `Unavailable for ${codecLabels[exportOptions.codec]}`}
      </span>
    </div>
  );
}

/** The format choices for the kind of export being made. */
export function ExportSettings() {
  const { exportOptions } = useEditor();
  const kind = exportOptions.kind;
  return (
    <div className="export-options">
      <div className="export-grid">
        <FormatField />
        {kind === 'audio' ? <QualityField /> : <ResolutionField />}
        {kind === 'video' && (
          <>
            <EncoderField />
            <QualityField />
          </>
        )}
      </div>
      {kind === 'video' && <GpuField />}
    </div>
  );
}
