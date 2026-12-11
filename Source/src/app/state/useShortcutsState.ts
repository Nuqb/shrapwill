import type { TimelineTool } from '../../features/timeline/types';
import { useState } from 'react';
import { readBindings, type Bindings } from '../../shortcuts';
export function useShortcutsState() {
  const [bindings, setBindings] = useState<Bindings>(readBindings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tool, setTool] = useState<TimelineTool>('select');
  const [snapping, setSnapping] = useState(true);
  return {
    bindings,
    setBindings,
    settingsOpen,
    setSettingsOpen,
    tool,
    setTool,
    snapping,
    setSnapping,
  };
}
