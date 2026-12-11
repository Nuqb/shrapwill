// The export dialog with a generated project; nothing is rendered or written.
// ?exists asks before replacing; ?gpu=none hides hardware encoders; ?range exports a range.
import { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { EditorContext } from '../src/app/EditorContext';
import { ExportDialog } from '../src/features/export/ExportDialog';
import { defaultExportOptions, type ExportOptions } from '../src/features/export/exportOptions';
import { emptySnapshot } from '../src/types';
import '../src/style.css';

const query = new URLSearchParams(location.search);
const project = { ...emptySnapshot().project, name: 'Summer trip', width: 1920, height: 1080 };
project.fps = { num: 60, den: 1 };
project.tracks = project.tracks.map((track, index) =>
  index === 0
    ? {
        ...track,
        clips: [{ id: 'clip', start: 0, duration: 17102 } as (typeof track.clips)[number]],
      }
    : track,
);
const encoders =
  query.get('gpu') === 'none' ? ['software'] : ['software', 'h264_nvenc', 'hevc_nvenc'];

function Fixture() {
  const [options, setOptions] = useState<ExportOptions>({
    ...defaultExportOptions,
    folder: 'G:\\Videos\\stickwar',
  });
  const [started, setStarted] = useState<unknown>(null);
  const updateExportOptions = useCallback(
    (change: Partial<ExportOptions>) => setOptions((old) => ({ ...old, ...change })),
    [],
  );
  window.exportFixture = { options: () => options, started: () => started };
  const editor = {
    p: project,
    frame: 4320,
    encoders,
    exportOptions: options,
    updateExportOptions,
    exportRange: query.has('range') ? [600, 1800] : null,
    currentExport: null,
    notify: (message: string) => console.info(message),
    setExportOpen: () => undefined,
    startExport: async (request: { title: string; replace: boolean }) => {
      if (query.has('exists') && !request.replace) return 'exists';
      setStarted({ ...request, options });
      return 'started';
    },
  };
  return (
    <EditorContext.Provider value={editor as never}>
      <ExportDialog />
    </EditorContext.Provider>
  );
}

declare global {
  interface Window {
    exportFixture: { options: () => ExportOptions; started: () => unknown };
  }
}

createRoot(document.getElementById('root')!).render(<Fixture />);
