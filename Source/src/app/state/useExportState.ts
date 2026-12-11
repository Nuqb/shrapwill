import type { Job } from '../../types';
import { useCallback, useState } from 'react';
import {
  readExportOptions,
  saveExportOptions,
  type ExportOptions,
} from '../../features/export/exportOptions';
export function useExportState() {
  const [exportOpen, setExportOpen] = useState(false);
  const [exportRange, setExportRange] = useState<[number, number] | null>(null);
  const [exportOptions, setOptions] = useState(readExportOptions);
  const [encoders, setEncoders] = useState(['software']);
  const [exportJob, setExportJob] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  /** Changes some export choices and remembers them for the next export. */
  const updateExportOptions = useCallback((change: Partial<ExportOptions>) => {
    setOptions((old) => {
      const next = { ...old, ...change };
      saveExportOptions(next);
      return next;
    });
  }, []);
  return {
    jobs,
    setJobs,
    exportOpen,
    exportRange,
    setExportRange,
    setExportOpen,
    exportOptions,
    updateExportOptions,
    encoders,
    setEncoders,
    exportJob,
    setExportJob,
  };
}
