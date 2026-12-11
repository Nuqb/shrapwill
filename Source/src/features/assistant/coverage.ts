// Every user-facing feature, mapped to the agent tool that performs it or to the reason
// the agent does not. The `Record` types make the build fail when a new action, editor
// action or settings page has no entry; coverage.test.ts checks desktop commands and
// that every named tool exists. See docs/assistant.md.
import type { ActionId } from '../../shortcuts';
import type { EditorActions } from '../../app/actions';
import type { SettingsCategory } from '../settings/useSettingsNavigation';

export type Coverage = { tool: string } | { excluded: string };

const run = { tool: 'run_action' } as const;
const pointerTool = {
  excluded: 'A pointer mode for the mouse. The agent makes the same changes with edits.',
};
const preview = {
  excluded: 'Previews a library item in the player for the user; the agent applies items directly.',
};

/** Keyboard and menu actions. `run_action` exposes the ones marked with it. */
const userView = "Changes only the user's view; the agent works in its own copy of the project.";
const playback =
  "Plays the user's player; the agent works in its own copy and sees frames with view_frames.";

export const actionCoverage: Record<ActionId, Coverage> = {
  new_project: { tool: 'new_project' },
  open_project: { tool: 'open_project' },
  save: { tool: 'save_project' },
  save_as: { tool: 'save_project' },
  import_media: { tool: 'import_media' },
  export_video: { tool: 'export_video' },
  settings: { tool: 'change_setting' },
  undo: {
    excluded:
      "Undo is the user's: the agent works in a draft the user accepts as one undo step, and corrects its mistakes with new edits.",
  },
  redo: { excluded: 'Redo belongs to the user after an undo; see undo.' },
  copy: run,
  cut: run,
  paste: run,
  duplicate: run,
  select_all: run,
  deselect: run,
  split: run,
  split_select_right: run,
  delete: run,
  ripple_delete: run,
  trim_start: run,
  trim_end: run,
  ripple_trim_start: run,
  ripple_trim_end: run,
  detach_audio: run,
  tool_select: pointerTool,
  tool_razor: pointerTool,
  tool_forward: pointerTool,
  tool_backward: pointerTool,
  tool_zoom: pointerTool,
  quick_text: { tool: 'add_title' },
  auto_ripple: run,
  connected_clips: run,
  snapping: {
    excluded: "A timeline preference of the user's; the agent places clips by exact frames.",
  },
  magnetic_timeline: run,
  play_pause: { excluded: playback },
  stop: { excluded: playback },
  previous_frame: run,
  next_frame: run,
  previous_second: run,
  next_second: run,
  start: run,
  end: run,
  previous_cut: run,
  next_cut: run,
  zoom_in: { excluded: userView },
  zoom_out: { excluded: userView },
  zoom_fit: { excluded: userView },
  track_menu: { excluded: 'Opens a menu; the agent adds tracks with the add_track edit.' },
  add_video_track: run,
  add_audio_track: run,
  add_title: { tool: 'add_title' },
  mute_track: run,
  lock_track: run,
  show_media: { excluded: userView },
  show_audio: { excluded: userView },
  show_titles: { excluded: userView },
  show_transitions: { excluded: userView },
  show_effects: { excluded: userView },
  show_filters: { excluded: userView },
  reset_layout: { excluded: userView },
  toggle_assistant: { excluded: 'Opens and closes this chat panel.' },
};

/** The editor's parameterised actions (createEditorActions). */
export const editorActionCoverage: Record<keyof EditorActions, Coverage> = {
  create: { tool: 'new_project' },
  recoverProject: { excluded: 'Recovery is offered to the user when Shrapwill starts.' },
  discardRecovery: { excluded: 'Recovery is offered to the user when Shrapwill starts.' },
  chooseProjectLocation: { tool: 'save_project' },
  applyProjectDetails: { tool: 'apply_edits' },
  addMedia: { tool: 'apply_edits' },
  addContentMedia: { tool: 'add_library_media' },
  addTitle: { tool: 'add_title' },
  addSticker: { tool: 'add_sticker' },
  insertTemplate: { tool: 'insert_template' },
  previewTemplate: preview,
  addEffectLayer: { tool: 'add_effect_layer' },
  replaceClipMedia: { tool: 'replace_clip_media' },
  relink: { tool: 'relink_media' },
  previewAsset: preview,
  previewTitle: preview,
  previewFilter: preview,
  previewVideoEffect: preview,
  previewTransition: preview,
  applyPreviewPreset: preview,
  previewContentMedia: preview,
  addPreviewedContent: { tool: 'add_library_media' },
  updatePresetTuning: {
    excluded: 'Library preview strength; the agent sets clip properties directly.',
  },
  changeQuality: { tool: 'change_setting' },
  startExport: { tool: 'export_video' },
  exportTo: { tool: 'export_video' },
  saveTo: { tool: 'save_project' },
  clipboardAction: { tool: 'run_action' },
  commitShortcuts: { tool: 'change_setting' },
  applyTransition: { tool: 'apply_transition' },
  applyFilter: { tool: 'apply_filter' },
  applyVideoEffect: { tool: 'apply_video_effect' },
  cancelJob: {
    excluded: 'The agent stops its own work through Stop; other jobs belong to the user.',
  },
};

/** Settings pages. */
export const settingsCoverage: Record<SettingsCategory, Coverage> = {
  home: { excluded: 'The list of settings pages.' },
  shortcuts: { tool: 'change_setting' },
  appearance: { tool: 'change_setting' },
  timeline: { tool: 'change_setting' },
  captions: { tool: 'change_setting' },
  agent: {
    excluded:
      'The agent never changes its own provider, key or permissions, or grants other AI apps access.',
  },
  updates: { excluded: 'Installing an update restarts Shrapwill; the user decides when.' },
};

const internal = (reason: string) => ({ excluded: reason });
const startup = internal('Runs when the editor starts or refreshes its state.');
const contentPack = internal('Loads bundled library content for the interface and the tools.');
const playerPreview = internal(
  'Draws previews in the player; the agent edits the project directly.',
);
const updates = internal('App updates restart Shrapwill; the user installs them.');
const own = internal('The agent connection itself.');
const outside = internal(
  'The connection outside AI apps use; only the user turns it on, so an AI never grants itself access.',
);

const review = internal(
  'The agent works in this draft; only the user reviews, accepts or discards it.',
);

/** Every desktop command registered in src-tauri/src/main.rs. */
export const commandCoverage: Record<string, Coverage> = {
  agent_draft_begin: own,
  agent_draft_snapshot: own,
  agent_draft_status: review,
  agent_draft_review: review,
  agent_draft_accept: review,
  agent_draft_discard: review,
  check_for_updates: updates,
  download_app_update: updates,
  cancel_app_update: updates,
  install_app_update: updates,
  restart_for_update: updates,
  prepare_audio: internal('Prepares audio effects for playback after property changes.'),
  measure_loudness: { tool: 'level_audio' },
  title_library: { tool: 'add_title' },
  edit_title_library: internal('Saves the user’s own title presets and voice profiles.'),
  start_captions: { tool: 'generate_captions' },
  caption_draft: { tool: 'generate_captions' },
  discard_captions: { tool: 'generate_captions' },
  caption_voices: internal('Asks the user to name new voices after captions are added.'),
  dismiss_caption_voice: internal('Asks the user to name new voices after captions are added.'),
  name_caption_voice: internal('Asks the user to name new voices after captions are added.'),
  apply_captions: { tool: 'generate_captions' },
  caption_conflicts: { tool: 'generate_captions' },
  save_caption_voice: internal(
    'The user saves a voice profile by naming a speaker in the transcript.',
  ),
  teach_caption_voice: internal('Saved voices learn when the user corrects a caption’s speaker.'),
  export_srt: { tool: 'export_captions' },
  transcription_settings: { tool: 'change_setting' },
  set_transcription_settings: { tool: 'change_setting' },
  download_speech_model: internal('Model downloads are started by the user in Settings.'),
  delete_speech_model: internal('Deleting files from disk is left to the user.'),
  set_speech_key: internal('API keys are entered only by the user.'),
  remove_speech_key: internal('API keys are entered only by the user.'),
  test_speech_key: internal('API keys are entered only by the user.'),
  content_pack_status: contentPack,
  set_content_pack_root: internal('The content pack location is chosen by the user.'),
  content_manifest: contentPack,
  content_fonts: contentPack,
  content_blob: contentPack,
  content_blobs: contentPack,
  content_cover: contentPack,
  content_motions: { tool: 'search_catalog' },
  add_content_media: { tool: 'add_library_media' },
  startup,
  editor_snapshot: startup,
  edit: { tool: 'apply_edits' },
  retime_clip: { tool: 'retime_clip' },
  history: actionCoverage.undo,
  clipboard: { tool: 'run_action' },
  new_project: { tool: 'new_project' },
  open_project: { tool: 'open_project' },
  recover_project: editorActionCoverage.recoverProject,
  save: { tool: 'save_project' },
  autosave: internal('Writes the crash-recovery copy in the background.'),
  discard_recovery: editorActionCoverage.discardRecovery,
  close_editor: internal('Closes the app; only the user does that.'),
  cancel_job: editorActionCoverage.cancelJob,
  import_media: { tool: 'import_media' },
  prepare_preview: internal('Builds playback proxies after imports.'),
  prepare_compatible_preview: { tool: 'change_setting' },
  prepare_media_artwork: internal('Builds thumbnails and waveforms in the background.'),
  relink_media: { tool: 'relink_media' },
  sticker_library: { tool: 'search_catalog' },
  import_sticker: { tool: 'add_sticker' },
  template_library: { tool: 'search_catalog' },
  prepare_template: { tool: 'insert_template' },
  import_media_now: { tool: 'replace_clip_media' },
  export_target_exists: internal(
    'The export dialog asks before replacing a file; the agent writes to paths the user named.',
  ),
  start_export: { tool: 'export_video' },
  preview_footage_blur: playerPreview,
  render_plan: startup,
  preview_title: playerPreview,
  preview_template: playerPreview,
  preview_title_frame: playerPreview,
  preview_shape_mask: playerPreview,
  title_motion_strip: playerPreview,
  preview_preset: playerPreview,
  clip_lut: playerPreview,
  analyze_transition_frame: playerPreview,
  mcp_start: outside,
  mcp_stop: outside,
  mcp_reply: outside,
  mcp_progress: outside,
  mcp_attention: outside,
  mcp_clients: outside,
  mcp_change_client: outside,
  assistant_settings: own,
  set_assistant_settings: own,
  set_assistant_key: own,
  remove_assistant_key: own,
  assistant_models: own,
  test_assistant: own,
  assistant_send: own,
  assistant_cancel: own,
  assistant_reference: { tool: 'describe_edit' },
  assistant_edits: { tool: 'apply_edits' },
  edit_properties_patch: { tool: 'update_clip_properties' },
};

/** The actions run_action may perform. */
export const runnableActions = (Object.keys(actionCoverage) as ActionId[]).filter(
  (id) => 'tool' in actionCoverage[id] && actionCoverage[id].tool === 'run_action',
);
