import { desktop } from '../../bridge';
import { useEditor } from '../EditorContext';
import { AppHeader } from './Header';
import { lazy, Suspense, useEffect, useState } from 'react';
import { MissingMediaNotice, BackgroundJobs, ToastMessage, BrowserBanner } from './Notifications';
import { ProjectLauncher } from '../../features/projects/Launcher';
import { NewProjectDialog } from '../../features/projects/NewProjectDialog';
import { ExportDialog } from '../../features/export/ExportDialog';
import { UnsavedPrompt, EditorPreferences } from './Overlays';
import { ProjectInfoDialog } from '../../features/projects/ProjectInfoDialog';
import { ProjectSettingsDialog } from '../../features/projects/ProjectSettingsDialog';
import { UpdateNotice } from '../../features/updates/UpdateNotice';
const EditorWorkspace = lazy(() => import('./Workspace'));

// Keep the active workspace (and its playback and panel state) when revisiting Home.
function WorkspaceAfterLaunch({ launcher }: { launcher: boolean }) {
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!launcher) setOpened(true);
  }, [launcher]);
  if (launcher && !opened) return null;
  return (
    <Suspense fallback={null}>
      <EditorWorkspace />
    </Suspense>
  );
}
export function EditorShell() {
  const {
    menu,
    setMenu,
    missing,
    activeJobs,
    exportOpen,
    toast,
    launcher,
    newOpen,
    leavePrompt,
    settingsOpen,
    projectInfoOpen,
    projectSettingsOpen,
    p,
  } = useEditor();
  return (
    <div
      className="app-shell"
      onPointerDown={() => {
        if (menu) setMenu('');
      }}
    >
      <AppHeader />
      <UpdateNotice />
      {!desktop && <BrowserBanner />}
      <WorkspaceAfterLaunch launcher={launcher} />
      {missing.length > 0 && <MissingMediaNotice />}
      {activeJobs.length > 0 && !exportOpen && <BackgroundJobs />}
      {toast && <ToastMessage key={toast} />}
      {launcher && <ProjectLauncher />}
      {newOpen && <NewProjectDialog />}
      {exportOpen && <ExportDialog />}
      {leavePrompt && <UnsavedPrompt />}
      {settingsOpen && <EditorPreferences />}
      {projectInfoOpen && <ProjectInfoDialog />}
      {projectSettingsOpen && <ProjectSettingsDialog key={p.id} />}
    </div>
  );
}
