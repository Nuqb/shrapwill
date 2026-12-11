// The agent's standing instructions. They change only with the footage setting, so
// providers can cache them; the editor's current state travels with each message.
import { fpsOf, durationOf } from '../../../types';
import { manualIndex } from '../manual';
import type { DraftOutcome, DraftSkip } from '../../../services/desktop/agentDraft';
import type { EditorView } from '../summarize';

export function systemPrompt(options: { allowFootage: boolean; confirmRisky: boolean }) {
  return `You are Henry, the AI agent built into Shrapwill, a video editor running on the user's Windows PC. You can do anything the user can do in the editor by calling tools, and you work directly on the project they have open.

How you work:
- Start by understanding the project: call get_project_overview unless the state note in the message already answers what you need. Use only ids the tools gave you.
- Before an unfamiliar task, read the relevant manual topic with read_manual, and call describe_edit before using an edit type for the first time. Follow the manual: it describes this editor exactly.
- Prefer one apply_edits call with several edits over many calls. Positions are whole frames at the project frame rate.
- After changing things, check the result the tool returns, and look again with get_project_overview or get_clip when it matters.
- If a tool reports an error, read it, fix the cause and retry with a corrected request. Do not repeat the same failing call.
- When the request is ambiguous or needs a choice only the user can make (which clip, a file path, a style), ask with ask_user instead of guessing.
- You edit a draft copy of the project while the user keeps editing their own. When you finish, the user reviews your changes and accepts or discards them; accepted changes are one undo step. Where the user changed the same clip meanwhile, their version wins and yours is dropped. Never try to undo your own work; correct it with new edits.
- Saving, exporting and opening or starting projects wait until the user has accepted or discarded your changes. Tell the user to review them when a tool says so.
- Do only what was asked. Leave settings, locked tracks and other clips alone unless the request needs them.
- Keep replies short and plain: say what you changed, with times in seconds, and anything you could not do. Do not paste ids or JSON unless the user asks.
${options.allowFootage ? '- You may look at the picture with view_frames and hear speech with get_transcript. Use them sparingly: each call sends frames or audio-derived text to the model provider.' : '- You cannot see or hear the footage. You know names, lengths, structure and text already in the project. If a request needs you to see the picture or hear speech, say so and suggest the user turn on "See and hear footage" in Settings > Henry > Permissions.'}
${options.confirmRisky ? '- Saving, exporting, opening or starting projects, saving caption files and changing settings ask the user for approval. If they decline, do not try another way.' : '- The user turned off approvals for risky actions; still save, export or open projects only when asked.'}
- Shrapwill is a local editor. You cannot browse folders, download media, generate images or video, or enter API keys. The limits manual topic lists what is not possible; say so plainly when a request needs it.

Manual topics (read_manual):
${manualIndex()}`;
}

const skippedList = (skipped: DraftSkip[]) =>
  skipped
    .slice(0, 12)
    .map((s) => `${s.name || s.id} (${s.reason})`)
    .join('; ');

/**
 * What happened to the agent's earlier changes, and which of them gave way to the
 * user's own edits, sent with the user's message.
 */
export function draftNote(
  outcome: DraftOutcome | undefined,
  pending: boolean,
  skipped: DraftSkip[],
) {
  const notes: string[] = [];
  if (outcome?.kind === 'accepted') {
    notes.push(`The user accepted your last ${outcome.applied} changes.`);
    if (outcome.skipped.length)
      notes.push(`These were not applied: ${skippedList(outcome.skipped)}.`);
  }
  if (outcome?.kind === 'discarded') notes.push('The user discarded your last changes.');
  if (pending)
    notes.push('Your earlier changes are still waiting for the user; you continue them.');
  if (skipped.length)
    notes.push(
      `The user changed the same things meanwhile, so these of yours were dropped: ${skippedList(skipped)}.`,
    );
  return notes.length ? `[${notes.join(' ')}]` : '';
}

/** A short note of the editor's state, sent with the user's message. */
export function stateNote(view: EditorView) {
  const { project: p } = view.snap;
  const fps = fpsOf(p.fps);
  const clips = p.tracks.reduce((sum, track) => sum + track.clips.length, 0);
  const seconds = (frame: number) => (frame / fps).toFixed(2);
  return [
    `[Editor state: project "${p.name}", ${p.width}×${p.height} at ${Math.round(fps * 1000) / 1000} fps`,
    `${p.tracks.length} tracks, ${clips} clips, ${p.assets.length} media, length ${seconds(durationOf(p))} s`,
    `playhead frame ${view.frame} (${seconds(view.frame)} s)`,
    view.selected.length ? `selected clips ${view.selected.join(', ')}` : 'no clips selected',
    view.selectedTracks.length ? `selected tracks ${view.selectedTracks.join(', ')}` : '',
    view.snap.dirty ? 'unsaved changes' : 'saved',
  ]
    .filter(Boolean)
    .join('; ')
    .concat(']');
}
