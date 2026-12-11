import { createContext, useContext, type ReactNode } from 'react';
import { useAssistant, type AssistantControls } from './useAssistant';

const AssistantContext = createContext<AssistantControls | null>(null);

/** Keeps one agent conversation for the workspace, whether or not the panel is shown. */
export function AssistantProvider({ children }: { children: ReactNode }) {
  const controls = useAssistant();
  return <AssistantContext.Provider value={controls}>{children}</AssistantContext.Provider>;
}

export function useAssistantControls() {
  const controls = useContext(AssistantContext);
  if (!controls) throw Error('useAssistantControls needs an AssistantProvider.');
  return controls;
}
