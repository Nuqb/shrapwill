import { useEffect, useState } from 'react';
import { AudioLines, Clapperboard, Download, Image, X } from 'lucide-react';
import { overlayMotion } from '../overlays/motion';
import { durationOf, fpsOf, timecode } from '../../types';
import { useEditor } from '../../app/EditorContext';
import { ExportSrtButton } from '../captions/AutoCaptionPanel';
import { SegmentedSwitch } from '../fields/SegmentedSwitch';
import { ExportProgress } from './ExportProgress';
import { ExportDestination, ExportSettings } from './ExportSettings';
import {
  codecLabels,
  exportFileName,
  exportKinds,
  exportSettings,
  type ExportKind,
} from './exportOptions';

const kindIcons = { video: Clapperboard, audio: AudioLines, image: Image };

export function ExportHeading() {
  const { setExportOpen, exportRange, currentExport } = useEditor();
  return (
    <div className="dialog-heading">
      <div>
        <span className="eyebrow">THE FINISHING TOUCH</span>
        <h2>{exportRange && !currentExport ? 'Export timeline range' : 'Export'}</h2>
      </div>
      <button aria-label="Close export dialog" onClick={() => setExportOpen(false)}>
        <X size={18} />
      </button>
    </div>
  );
}

/** One line describing what the export will write. */
function ExportSummary() {
  const { p, exportRange, exportOptions, encoders, frame } = useEditor();
  const settings = exportSettings(exportOptions, p, encoders);
  const size = `${settings.width} × ${settings.height}`;
  const span = exportRange ? exportRange[1] - exportRange[0] : durationOf(p);
  const parts: Record<ExportKind, string[]> = {
    video: [
      timecode(span, p.fps),
      size,
      `${fpsOf(p.fps).toFixed(2).replace('.00', '')} fps`,
      codecLabels[settings.codec],
    ],
    audio: [timecode(span, p.fps), '48 kHz stereo'],
    image: [`Frame at ${timecode(Math.min(frame, Math.max(0, durationOf(p) - 1)), p.fps)}`, size],
  };
  return <p className="export-summary">{parts[exportOptions.kind].join('  ·  ')}</p>;
}

/** Asks before an export replaces a file of the same name. */
function ReplacePrompt({
  file,
  onCancel,
  onReplace,
}: {
  file: string;
  onCancel: () => void;
  onReplace: () => void;
}) {
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', cancel, true);
    return () => window.removeEventListener('keydown', cancel, true);
  }, [onCancel]);
  return (
    <div className="export-replace" role="alertdialog" aria-labelledby="export-replace-title">
      <div className="export-replace-card">
        <h3 id="export-replace-title">Replace “{file}”?</h3>
        <p>A file with this name is already in this folder.</p>
        <div className="export-replace-actions">
          <button className="secondary" onClick={onCancel}>
            Cancel
          </button>
          <button className="primary" autoFocus onClick={onReplace}>
            Replace
          </button>
        </div>
      </div>
    </div>
  );
}

/** The choices made before an export starts. */
function ExportChoices() {
  const { p, exportRange, exportOptions, updateExportOptions, startExport } = useEditor();
  const [title, setTitle] = useState(() =>
    exportRange ? `${p.name} ${exportRange[0]}-${exportRange[1]}` : p.name,
  );
  const [asking, setAsking] = useState(false);
  const [starting, setStarting] = useState(false);
  const file = exportFileName(title, exportOptions.formats[exportOptions.kind]);
  const start = async (replace: boolean) => {
    if (starting || !durationOf(p)) return;
    setStarting(true);
    setAsking((await startExport({ title, replace })) === 'exists');
    setStarting(false);
  };
  return (
    <>
      <SegmentedSwitch
        label="Export as"
        value={exportOptions.kind}
        options={exportKinds.map((kind) => ({ ...kind, icon: kindIcons[kind.value] }))}
        onChange={(kind) => updateExportOptions({ kind })}
      />
      <ExportDestination title={title} onTitle={setTitle} onSubmit={() => void start(false)} />
      <div className="export-divider" />
      <ExportSettings />
      <ExportSummary />
      <div className="dialog-footer">
        {exportRange ? <span /> : <ExportSrtButton />}
        <button
          className="primary"
          disabled={!durationOf(p) || starting || !exportOptions.folder}
          onClick={() => void start(false)}
        >
          <Download size={15} /> Export
        </button>
      </div>
      {asking && (
        <ReplacePrompt
          file={file}
          onCancel={() => setAsking(false)}
          onReplace={() => void start(true)}
        />
      )}
    </>
  );
}

export function ExportForm() {
  const { currentExport } = useEditor();
  return (
    <div className="dialog export-dialog">
      <ExportHeading />
      {currentExport ? <ExportProgress /> : <ExportChoices />}
    </div>
  );
}

export function ExportDialog() {
  return (
    <div ref={overlayMotion} className="modal-backdrop">
      <ExportForm />
    </div>
  );
}
