import { invoke, convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { listen } from '@tauri-apps/api/event';
import type { Snapshot } from '../../types';
import { EditorStateStore, type UpdateAck } from './stateUpdates';
export const desktop = isTauri();
export const editorState = new EditorStateStore(() => invoke<Snapshot>('editor_snapshot'));
/** The AI agent's draft of the project, which the user reviews before it is applied. */
export const draftState = new EditorStateStore(() => invoke<Snapshot>('agent_draft_snapshot'), {
  newSessions: true,
});
/** Which copy of the project a command acts on: the user's or the agent's draft. */
export type Workspace = 'main' | 'draft';
const compactCommands = new Set([
  'edit',
  'assistant_edits',
  'edit_properties_patch',
  'apply_captions',
  'history',
  'clipboard',
  'new_project',
  'open_project',
  'recover_project',
  'save',
  'agent_draft_accept',
]);
/** Commands that change the user's project; they wait while the user reviews the agent's changes. */
const projectChanges = new Set([
  'edit',
  'history',
  'clipboard',
  'assistant_edits',
  'edit_properties_patch',
  'apply_captions',
  'retime_clip',
  'import_media',
  'import_media_now',
  'import_sticker',
  'add_content_media',
  'relink_media',
]);
let reviewing = false;
/** While on, the user's own project edits are refused, since the timeline shows the proposal. */
export function setReviewing(on: boolean) {
  reviewing = on;
}
export async function call<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!desktop) throw Error('Open the Shrapwill desktop app to edit local media.');
  if (reviewing && args.workspace !== 'draft' && projectChanges.has(command))
    throw Error('Leave review to edit.');
  if (compactCommands.has(command)) {
    const store = args.workspace === 'draft' ? draftState : editorState;
    const result = await invoke<UpdateAck | { snapshot: UpdateAck; selected: string[] }>(command, {
      ...args,
      compact: true,
    });
    if ('snapshot' in result)
      return { ...result, snapshot: await store.waitFor(result.snapshot) } as T;
    return (await store.waitFor(result)) as T;
  }
  const result = await invoke<T>(command, args);
  if (command === 'startup') {
    const startup = result as T & { snapshot: Snapshot };
    startup.snapshot = editorState.full(startup.snapshot);
  }
  return result;
}
export const assetUrl = (path: string | null | undefined) =>
  path ? (desktop ? convertFileSrc(path) : path) : '';
export const events = listen;
export async function chooseMedia() {
  return open({
    multiple: true,
    title: 'Import media',
    filters: [
      {
        name: 'Video, audio & images',
        extensions: [
          'mp4',
          'mov',
          'mkv',
          'webm',
          'avi',
          'm4v',
          'mts',
          'm2ts',
          'mp3',
          'wav',
          'aac',
          'm4a',
          'flac',
          'ogg',
          'opus',
          'png',
          'jpg',
          'jpeg',
          'bmp',
          'webp',
          'tif',
          'tiff',
        ],
      },
    ],
  });
}
export async function chooseProject() {
  return open({
    multiple: false,
    title: 'Open a Shrapwill project',
    filters: [{ name: 'Shrapwill project', extensions: ['cutline'] }],
  });
}
export async function saveProjectPath(name: string) {
  return save({
    title: 'Save project',
    defaultPath: `${name}.cutline`,
    filters: [{ name: 'Shrapwill project', extensions: ['cutline'] }],
  });
}
/** Asks for the folder exports are saved in. */
export async function chooseExportFolder(current: string) {
  const folder = await open({
    directory: true,
    multiple: false,
    title: 'Save exports to',
    defaultPath: current || undefined,
  });
  return typeof folder === 'string' ? folder : null;
}
/** The user's Videos folder, where exports go until another folder is chosen. */
export async function videosFolder() {
  if (!desktop) return '';
  const { videoDir } = await import('@tauri-apps/api/path');
  return videoDir().catch(() => '');
}
