import { useEffect } from 'react';
import { commands, commandFor, isTextEntry } from '../../shortcuts';
import type { LifecycleContext } from './types';
import { isProjectText } from '../../features/fields/projectText';

function cancelEditorSelection(ctx: LifecycleContext) {
  ctx.setMenu('');
  ctx.setNewOpen(false);
  ctx.setExportOpen(false);
  ctx.setSource(null);
  ctx.setSelected([]);
  ctx.setSelectedTracks([]);
  ctx.setTool('select');
}

function handleKey(ctx: LifecycleContext, event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return;
  if (document.querySelector('dialog:modal')) return;
  if (event.key === 'Escape' && document.querySelector(':popover-open')) return;
  if (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    event.key.toLowerCase() === 'c' &&
    window.getSelection()?.toString()
  )
    return;
  const state = ctx.keyboardState.current;
  if (state.settingsOpen || state.unsavedOpen || state.projectInfoOpen) return;
  if (event.key === 'Escape' && !isTextEntry(event.target)) {
    event.preventDefault();
    cancelEditorSelection(ctx);
    return;
  }
  if (state.newOpen || state.exportOpen) return;
  const typing = isTextEntry(event.target);
  if (typing && (!isProjectText(event.target) || !(event.ctrlKey || event.metaKey))) return;
  const action = commandFor(state.bindings, event);
  if (typing && action !== 'save' && action !== 'save_as') return;
  if (!action || (state.launcher && commands[action].scope === 'editor')) return;
  event.preventDefault();
  const definition = commands[action];
  if (event.repeat && !('repeat' in definition && definition.repeat)) return;
  ctx.dispatch.current(action);
}

export function useEditorKeyboard(ctx: LifecycleContext) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => handleKey(ctx, event);
    const puppetHistory = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !(target instanceof Element) ||
        !(
          target.closest('dialog.puppet-dialog:modal') ||
          (target === document.body && document.querySelector('dialog.puppet-dialog:modal'))
        ) ||
        target.closest(
          'textarea,input:not([type="range"]):not([type="button"]),[contenteditable="true"]',
        )
      )
        return;
      const action = commandFor(ctx.keyboardState.current.bindings, event);
      if (action !== 'undo' && action !== 'redo') return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) ctx.dispatch.current(action);
    };
    window.addEventListener('keydown', puppetHistory, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keydown', puppetHistory, true);
    };
  }, []);
}
