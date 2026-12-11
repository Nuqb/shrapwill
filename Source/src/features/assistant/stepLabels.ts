// Plain words for each agent step: what it is doing, and what it did.

/** [while running, when finished] */
const labels: Record<string, [string, string]> = {
  get_project_overview: ['Reading the project', 'Read the project'],
  get_clip: ['Reading a clip', 'Read a clip'],
  read_manual: ['Reading the manual', 'Read the manual'],
  describe_edit: ['Looking up an edit', 'Looked up an edit'],
  describe_properties: ['Looking up clip settings', 'Looked up clip settings'],
  apply_edits: ['Editing the timeline', 'Edited the timeline'],
  update_clip_properties: ['Changing clip settings', 'Changed clip settings'],
  run_action: ['Running a command', 'Ran a command'],
  select: ['Selecting', 'Selected'],
  search_catalog: ['Searching the library', 'Searched the library'],
  apply_transition: ['Adding a transition', 'Added a transition'],
  apply_filter: ['Applying a filter', 'Applied a filter'],
  apply_video_effect: ['Applying an effect', 'Applied an effect'],
  add_effect_layer: ['Adding an effect layer', 'Added an effect layer'],
  add_title: ['Adding a title', 'Added a title'],
  add_sticker: ['Adding a sticker', 'Added a sticker'],
  insert_template: ['Inserting a template', 'Inserted a template'],
  add_library_media: ['Adding library media', 'Added library media'],
  import_media: ['Importing media', 'Imported media'],
  relink_media: ['Relinking media', 'Relinked media'],
  replace_clip_media: ['Replacing clip media', 'Replaced clip media'],
  retime_clip: ['Changing clip speed', 'Changed clip speed'],
  level_audio: ['Levelling audio', 'Levelled audio'],
  find_silences: ['Finding pauses', 'Found pauses'],
  generate_captions: ['Generating captions', 'Generated captions'],
  get_transcript: ['Transcribing speech', 'Read the transcript'],
  export_captions: ['Exporting captions', 'Exported captions'],
  save_project: ['Saving the project', 'Saved the project'],
  open_project: ['Opening a project', 'Opened a project'],
  new_project: ['Starting a new project', 'Started a new project'],
  export_video: ['Exporting the video', 'Exported the video'],
  change_setting: ['Changing a setting', 'Changed a setting'],
  view_frames: ['Looking at frames', 'Looked at frames'],
  ask_user: ['Asking you', 'Asked you'],
};

const words = (value: unknown) => String(value).replace(/_/g, ' ');

/** Details that make a step clearer, such as the command or search. */
function detail(name: string, input: Record<string, unknown>) {
  if (name === 'run_action' && typeof input.action === 'string') return words(input.action);
  if (name === 'search_catalog' && typeof input.kind === 'string')
    return `${words(input.kind)}${input.query ? ` “${String(input.query)}”` : ''}`;
  if (name === 'read_manual' && typeof input.topic === 'string') return words(input.topic);
  if (name === 'ask_user' && typeof input.question === 'string') return input.question;
  if (name === 'apply_edits' && Array.isArray(input.edits))
    return `${input.edits.length} edit${input.edits.length === 1 ? '' : 's'}`;
  return '';
}

/** A short description of a step, in the running or finished form. */
export function stepLabel(name: string, input: Record<string, unknown>, finished = true) {
  const pair = labels[name];
  const base = pair ? pair[finished ? 1 : 0] : words(name);
  const extra = detail(name, input);
  const label = extra ? `${base}: ${extra}` : base;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** What the agent is preparing while a tool call streams in. */
export const preparingLabel = (name: string) => `${stepLabel(name, {}, false)}…`;
