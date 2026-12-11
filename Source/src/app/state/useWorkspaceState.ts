import { useState } from 'react';
import { type Properties } from '../../types';
import type { TitleDraft } from '../../features/inspector/title/useTitleForm';
import { readLayout } from '../config';
import type { SettingsSection } from '../../features/settings/useSettingsNavigation';
export function useWorkspaceState() {
  const [menu, setMenu] = useState('');
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('home');
  const [projectInfoOpen, setProjectInfoOpen] = useState(false);
  const [projectSettingsOpen, setProjectSettingsOpen] = useState(false);
  const [layout, setLayout] = useState(readLayout);
  const [draft, setDraft] = useState<Properties | null>(null);
  const [titleDraft, setTitleDraft] = useState<TitleDraft | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  /** The user is reviewing the AI agent's proposed changes; their own edits wait. */
  const [reviewing, setReviewingState] = useState(false);
  return {
    menu,
    setMenu,
    layout,
    setLayout,
    draft,
    setDraft,
    titleDraft,
    setTitleDraft,
    projectInfoOpen,
    setProjectInfoOpen,
    projectSettingsOpen,
    setProjectSettingsOpen,
    settingsSection,
    setSettingsSection,
    assistantOpen,
    setAssistantOpen,
    reviewing,
    setReviewingState,
  };
}
