import { useEffect } from 'react';
import { call, desktop } from '../../services/desktop/client';
import { useDesktopEvents } from './useDesktopEvents';
import { useEditorKeyboard } from './useEditorKeyboard';
import type { LifecycleContext } from './types';
import { isProjectText } from '../../features/fields/projectText';
function useRecoveryAutosave(ctx: LifecycleContext) {
  const { notify } = ctx;
  useEffect(() => {
    const timer = setInterval(() => {
      if (desktop) void call('autosave').catch((error) => notify(`Recovery save failed: ${error}`));
    }, 30000);
    return () => clearInterval(timer);
  }, [notify]);
}
function useEditorPersistence(ctx: LifecycleContext) {
  const { layout, snap } = ctx;
  useEffect(() => {
    localStorage.setItem('cutline-layout', JSON.stringify(layout));
  }, [layout]);
  useEffect(() => {
    document.title = `${snap.dirty ? '• ' : ''}${snap.project.name} — Shrapwill`;
  }, [snap.dirty, snap.project.name]);
}
export function useEditorLifecycle(ctx: LifecycleContext) {
  useEffect(() => {
    // A timeline gesture can replace the inspector on pointerdown and cancel native blur.
    const leaveField = (event: PointerEvent) => {
      const field = document.activeElement;
      if (field !== event.target && isProjectText(field)) field.blur();
    };
    window.addEventListener('pointerdown', leaveField, true);
    return () => window.removeEventListener('pointerdown', leaveField, true);
  }, []);
  useDesktopEvents(ctx);
  useRecoveryAutosave(ctx);
  useEditorPersistence(ctx);
  useEditorKeyboard(ctx);
}
