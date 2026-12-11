import { isRenderedSource } from '../../types';
import { type ActionId } from '../../shortcuts';
import type { CommandContext } from './types';
import { fileHandlers } from './file';
import { editingHandlers } from './editing';
import { playbackHandlers } from './playback';
import { timelineHandlers } from './timeline';
import { workspaceHandlers } from './workspace';
import { sourcePlayback } from '../../features/preview/sourcePlayback';
const handlers = {
  ...fileHandlers,
  ...editingHandlers,
  ...playbackHandlers,
  ...timelineHandlers,
  ...workspaceHandlers,
};
/** Commands that leave the project alone, so they work while reviewing the agent's changes. */
const allowedInReview = new Set<ActionId>([
  'play_pause',
  'stop',
  'zoom_in',
  'zoom_out',
  'zoom_fit',
  'toggle_assistant',
  'settings',
  'show_media',
  'show_audio',
  'show_titles',
  'show_transitions',
  'show_effects',
  'show_filters',
  'reset_layout',
  'save',
  'save_as',
  'deselect',
  'select_all',
  'copy',
  'tool_select',
  'tool_zoom',
  'previous_frame',
  'next_frame',
  'previous_second',
  'next_second',
  'start',
  'end',
  'previous_cut',
  'next_cut',
]);
/** `agent` marks commands the AI agent runs itself. */
export function createActionDispatcher(ctx: CommandContext) {
  return (id: ActionId, origin?: 'agent') => {
    if (ctx.reviewing && origin !== 'agent' && !allowedInReview.has(id)) {
      ctx.notify('Leave review to edit.');
      return;
    }
    ctx.setMenu('');
    if (isRenderedSource(ctx.source) && sourcePlayback(ctx.source, id)) {
      ctx.setSource((source) =>
        isRenderedSource(source) ? (sourcePlayback(source, id) ?? source) : source,
      );
      return;
    }
    handlers[id](ctx);
  };
}
