import { type ActionId } from '../../shortcuts';
import type { CommandContext, CommandHandlers } from './types';
export const editingHandlers = {
  undo: (ctx: CommandContext) => {
    const { history } = ctx;
    void history('undo');
  },
  redo: (ctx: CommandContext) => {
    const { history } = ctx;
    void history('redo');
  },
  copy: (ctx: CommandContext) => {
    const { clipboardAction } = ctx;
    const id: ActionId = 'copy';
    void clipboardAction(id);
  },
  cut: (ctx: CommandContext) => {
    const { clipboardAction } = ctx;
    const id: ActionId = 'cut';
    void clipboardAction(id);
  },
  paste: (ctx: CommandContext) => {
    const { clipboardAction } = ctx;
    const id: ActionId = 'paste';
    void clipboardAction(id);
  },
  duplicate: (ctx: CommandContext) => {
    const { clipboardAction } = ctx;
    const id: ActionId = 'duplicate';
    void clipboardAction(id);
  },
  select_all: (ctx: CommandContext) => {
    const { selectedTracks, selectClips, selectTracks, p } = ctx;
    if (selectedTracks.length) selectTracks(p.tracks.filter((t) => !t.locked).map((t) => t.id));
    else selectClips(p.tracks.filter((t) => !t.locked).flatMap((t) => t.clips.map((c) => c.id)));
  },
  deselect: (ctx: CommandContext) => {
    const { selectClips } = ctx;
    selectClips([]);
  },
  split: (ctx: CommandContext) => {
    const { split } = ctx;
    split();
  },
  split_select_right: (ctx: CommandContext) => {
    const { splitSelectRight } = ctx;
    splitSelectRight();
  },
  delete: (ctx: CommandContext) => {
    const { remove } = ctx;
    remove(false);
  },
  ripple_delete: (ctx: CommandContext) => {
    const { remove } = ctx;
    remove(true);
  },
  detach_audio: (ctx: CommandContext) => {
    const { detach } = ctx;
    detach();
  },
  trim_start: (ctx: CommandContext) => trimToPlayhead(ctx, 'left', false),
  trim_end: (ctx: CommandContext) => trimToPlayhead(ctx, 'right', false),
  ripple_trim_start: (ctx: CommandContext) => trimToPlayhead(ctx, 'left', true),
  ripple_trim_end: (ctx: CommandContext) => trimToPlayhead(ctx, 'right', true),
} satisfies CommandHandlers;

/**
 * Trims the selected clips under the playhead, or every clip under the playhead
 * on unlocked tracks when none of the selection is there.
 */
function trimToPlayhead(ctx: CommandContext, edge: 'left' | 'right', ripple: boolean) {
  const { p, selected, frame, edit, notify, setPlaying } = ctx;
  const under = p.tracks
    .filter((track) => !track.locked)
    .flatMap((track) => track.clips)
    .filter((clip) => frame > clip.start && frame < clip.start + clip.duration)
    .map((clip) => clip.id);
  const chosen = under.filter((id) => selected.includes(id));
  const ids = chosen.length ? chosen : under;
  if (!ids.length) {
    notify('Place the playhead inside a clip to trim.');
    return;
  }
  setPlaying(false);
  void edit({ type: 'trim_to_playhead', ids, edge, frame, ripple });
}
