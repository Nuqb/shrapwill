# Editing the timeline

Every change to a project is an edit. `apply_edits` sends a list of edits in
order; each one is checked by the editor and either applies completely or not at
all. If an edit fails, the ones before it stay applied and the reply names the
failing edit and the reason. Call `describe_edit` for the fields and an example
of any edit before using it for the first time.

Positions are whole timeline frames. Convert seconds with the project frame
rate: `frame = round(seconds × num ÷ den)`. Read ids from
`get_project_overview`; never invent them.

## Project and timeline modes

- `project_settings`: canvas size and frame rate. Vertical video is 1080×1920.
- `rename`: the project name.
- `set_magnetic_timeline`: keeps the main video track gapless.
- `set_auto_ripple`: insertions, trims and deletions move later content.
- `set_connected_clips`: clips on other tracks follow the main-track clip under them.

## Keyframe visibility

Use `change_setting` with setting `keyframe_visibility` and value `always` or `selected` to choose which clips show keyframes. This local preference controls the yellow diamonds and audio dots drawn on clips. Use the separate `keyframe_rows` setting with `selected` (default) or `always` for expanded bars and graphs.

## Tracks

- `add_track`: kind `video`, `audio` or `text`.
- `set_track`: rename, lock, mute or hide. A locked track rejects every edit to its clips; unlock it first only when the user asked for changes there.
- `delete_tracks`: removes tracks and everything on them.
- `set_text_default`: the starting style for new titles and captions on a text track.

## Adding content

- `add_clip`: places imported media. Import files first with `import_media`.
- `add_title`: a library title design; find ids with `search_catalog` kind `titles`.
- `add_custom_title`: a title with explicit text, size, colour and position.
- `add_captions`: timed caption cues. `generate_captions` creates them from speech.
- `add_sticker`: transparent sticker media; the `add_sticker` tool imports a library sticker and places it.
- `add_effect_layer`: an effect applied to everything below it.
- `add_template_title`: a layered animated title; use the `add_title` tool with its `pack:` id.
- `insert_template`: a split-screen layout; use the `insert_template` tool.
- `replace_media`: swaps a clip's media and keeps its timing.

## Arranging and cutting

- `move`: shifts clips by a number of frames and optionally onto another track of the same kind. Linked audio moves with its video.
- `trim`: moves the left or right edge of one clip to a frame.
- `split`: cuts clips in two at a frame inside them.
- `trim_to_playhead`: removes the part before (`left`) or after (`right`) a frame.
- `delete`: removes clips; `ripple: true` closes the gap.
- `detach_audio`: unlinks a video clip's audio onto an audio track that is free at that time, adding a new audio track when none is.

## Clip appearance and sound

- `properties`: replaces all of a clip's properties. Use `update_clip_properties` instead: it changes only the fields you name. `describe_properties` lists every property with its range.
- `set_transition`: the transition into a video clip from the previous clip; kind `none` removes it. Find kinds with `search_catalog` kind `transitions`.
- `level_clips_audio`: volume changes keyed on top of each clip's volume. `level_audio` measures and levels automatically.

## Titles and captions

- `set_title`: replaces a title's text and formatting; read it with `get_clip` first and keep fields you are not changing.
- `align_title`: places a title at one of nine frame positions (`align` left/center/right, `vertical_anchor` top/middle/bottom) and clears its x/y offset, like the Alignment grid.
- `set_title_slot`: one editable text slot of a layered title.
- `style_caption_track`: copies one caption's style to its whole track.
- `apply_title_style`: copies a static title's or caption's look (style, colour, size, formatting) to the other titles of its kind on its track (`scope` `track`, default) or on every unlocked track (`scope` `project`), like **Apply to all** in the Titles tab. Template titles are skipped.
- `set_caption_speaker`: relabels and optionally restyles one speaker's captions.

## Edits made by dedicated tools

These need media or assets prepared first, so `apply_edits` rejects them:

- `retime`: use `retime_clip` for speed, reverse and speed ramps.
- `relink`: use `relink_media` to point missing media at a file.
- `insert_template`: use `insert_template`.
- `add_template_title`: use `add_title` with a `pack:` title id.
