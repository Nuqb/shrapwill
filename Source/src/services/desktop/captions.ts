import { save } from '@tauri-apps/plugin-dialog';
import { call, type Workspace } from './client';
import type { Snapshot, StaticTitle } from '../../types';

export type { StaticTitle } from '../../types';
/**
 * A saved title or caption style. `voice` is a voice profile's caption text, listed with the
 * titles; it follows the profile and is changed in Voice Profiles.
 */
export type Preset = {
  id: string;
  name: string;
  kind: 'title' | 'caption' | 'voice';
  value: StaticTitle;
};
/** Whether a preset can be inserted as a title. */
export const insertable = (preset: Preset) => preset.kind === 'title' || preset.kind === 'voice';
export type VoiceProfile = { id: string; name: string; style: StaticTitle; samples?: number };
export type TitleLibrary = {
  presets: Preset[];
  profiles: VoiceProfile[];
  defaultStyle: StaticTitle;
};
export type LibraryEdit =
  | { type: 'save_preset'; name: string; kind: 'title' | 'caption'; value: StaticTitle }
  | { type: 'rename_preset'; id: string; name: string }
  | { type: 'delete_preset'; id: string }
  | { type: 'change_profile'; id: string; name: string; style: StaticTitle }
  | { type: 'delete_profile'; id: string }
  | { type: 'forget_samples'; id: string };

type Generation = { token: string; job: string };
export type CaptionLine = { start: number; end: number; text: string; speaker: number | null };
/** A detected voice: a recognised saved voice, or a numbered speaker. */
export type DetectedSpeaker = {
  index: number;
  id: string;
  name: string;
  style: StaticTitle | null;
};
export type CaptionDraft = { lines: CaptionLine[]; speakers: DetectedSpeaker[] };
export type CaptionCue = Omit<CaptionLine, 'speaker'> & {
  speaker: { id: string; name: string };
  style: StaticTitle;
};

export const titleLibraryChanged = 'shrapwill-title-library-changed';
export const getTitleLibrary = () => call<TitleLibrary>('title_library');
export async function editTitleLibrary(operation: LibraryEdit) {
  const library = await call<TitleLibrary>('edit_title_library', { operation });
  window.dispatchEvent(new Event(titleLibraryChanged));
  return library;
}
/** `speakerCount` is how many people talk, or null to detect it. */
export const startCaptions = (
  selection: string[],
  identify: boolean,
  speakerCount: number | null = null,
  workspace?: Workspace,
) => call<Generation>('start_captions', { selection, identify, speakerCount, workspace });
export const fetchCaptions = (token: string, workspace?: Workspace) =>
  call<CaptionDraft>('caption_draft', { token, workspace });
export const discardCaptions = (token: string) => call<void>('discard_captions', { token });
/** Where captions go: a text track, a track for each speaker, or (neither) a new track. */
export type CaptionPlacement = {
  trackId?: string;
  bySpeaker?: boolean;
  /** With `bySpeaker`, the track chosen for a speaker: speaker id to track id. */
  speakerTracks?: Record<string, string>;
  /** Where a new caption overlaps a clip already on its track; nothing is added by default. */
  existing?: 'replace' | 'keep';
};
/** How many of the cues would overlap a clip already on the track they are going to. */
export const captionConflicts = (
  cues: CaptionCue[],
  placement: CaptionPlacement,
  workspace?: Workspace,
) => call<number>('caption_conflicts', { cues, placement, workspace });
export const applyCaptions = (
  token: string,
  cues: CaptionCue[],
  placement: CaptionPlacement = {},
  workspace?: Workspace,
) => call<Snapshot>('apply_captions', { token, cues, placement, workspace });
export const cancelCaptions = (id: string) => call<void>('cancel_job', { id });
/** A voice in captions added this session that has not been named yet. */
export type VoicePrompt = { id: string; suggestion: VoiceProfile | null };
export type VoiceAnswer = { type: 'profile'; id: string } | { type: 'new'; name: string };
export const captionVoices = () => call<VoicePrompt[]>('caption_voices');
export const dismissCaptionVoice = (speaker: string) =>
  call<void>('dismiss_caption_voice', { speaker });
export async function nameCaptionVoice(speaker: string, trackId: string, answer: VoiceAnswer) {
  const snapshot = await call<Snapshot>('name_caption_voice', { speaker, trackId, answer });
  window.dispatchEvent(new Event(titleLibraryChanged));
  return snapshot;
}
/**
 * Adds the audio under a caption to the saved voice it is labelled with. Resolves to the
 * person's name when their voice profile learned from it.
 */
/**
 * Saves the voice heard under a caption as a new voice profile with the caption's look.
 * Rejects when the caption has too little clear speech to sample.
 */
export async function saveCaptionVoice(clipId: string, name: string) {
  const profile = await call<VoiceProfile>('save_caption_voice', { clipId, name });
  window.dispatchEvent(new Event(titleLibraryChanged));
  return profile;
}
export async function teachCaptionVoice(clipId: string) {
  const name = await call<string | null>('teach_caption_voice', { clipId });
  if (name) window.dispatchEvent(new Event(titleLibraryChanged));
  return name;
}
export async function exportCaptions(name: string) {
  const path = await save({
    title: 'Export captions',
    defaultPath: `${name}.srt`,
    filters: [{ name: 'SubRip subtitles', extensions: ['srt'] }],
  });
  if (path) await call<void>('export_srt', { path });
  return Boolean(path);
}
