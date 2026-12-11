# Titles and captions

## Adding titles

- `add_title` places a title design from the library and can set its text. Find
  designs with `search_catalog` kind `titles`: built-in styles (such as `plain`,
  `lower`, `cinematic`), the user's saved titles (`custom:` ids) and layered
  animated designs from the content pack (`pack:` ids).
- `quick-text` is the plain Quick Text style used for captions.
- For exact text, size, colour and position in one step use the
  `add_custom_title` edit with `apply_edits`.
- Titles go on a text track by default; pass `trackId` to choose one.

## Changing titles

Click a saved custom title to preview it. Its three-dot menu offers Insert,
Rename and Delete. Double-click a title clip on the timeline to edit its words in
a small popup beside the pointer, or double-click its visible text in the player
to type over it in place. Enter or clicking away
keeps the change in one undo step; Escape cancels. Shift+Enter adds a line.
For the same edit through the agent, use `set_title` or `set_title_slot`.

- To change a text track default, read its `textDefault` with
  `get_project_overview` and the track's `trackId`. Copy the preset into
  `set_text_default` and edit the requested fields, for example `title.fontSize`.
  Set `apply_existing` to true when the user wants the same change on static
  titles and captions already on that track. Their wording, timing, speaker
  and unrelated overrides are preserved in the same undo step.
- A `move` with `target_track` set to another text track restyles the moved
  static titles and captions to that track's text default, keeping their text,
  timing and speaker. Layered template titles keep their design.
- In **Settings > Timeline**, users can choose what happens when they edit text
  track defaults. Use `change_setting` with `setting: "text_track_defaults"`
  and `value` set to `ask`, `existing` or `future` to change this preference.

- Read the clip with `get_clip` first. The `title` object holds `text`, `style`,
  `fontSize` (8 to 250, in 1080p canvas pixels), `color` (`#rrggbb`) and optional
  `format` (font family, alignment, fill, outline, shadow, spacing and more).
- `set_title` replaces the whole title object: copy the current one and change
  only what the user asked for.
- In **Titles > Layout Option**, Letter Spacing uses canvas pixels
  (`format.letterSpacing`, −20 to 100). Line Height adjusts the space between
  lines by a percentage of the font size (−60 to 280). Zero uses the default
  1.2× line height. For example, a panel value of 20 is `format.lineSpacing: 1.4`.
  The Alignment grid places the text at one of nine frame positions and clears
  any x/y offset from dragging it, so the chosen position is exact. Do the same
  with the `align_title` edit, for example `align` `right` and
  `vertical_anchor` `top`.
- Layered (`pack:`) titles have text slots; change them with `set_title_slot`
  using the slot ids shown by `get_clip`.
- Position, scale, rotation and opacity of a title are clip properties: use
  `update_clip_properties` (x and y are pixel offsets from the centre).
- Title motion (fade, slide, typewriter and so on) is the `animation` property;
  find ids with `search_catalog` kind `animations` and prefer items marked
  `forTitles`.

## Captions

- `generate_captions` transcribes speech with the user's caption settings
  (local model or their chosen service) and adds timed captions on a text track.
  Pass `clipIds` to caption only some clips and `identifySpeakers` to label
  speakers.
- Who spoke is most reliable when the user's caption service is Deepgram,
  ElevenLabs, AssemblyAI or Speechmatics, which tell speakers apart themselves.
  With the local model or an OpenAI-style service, speakers are detected on the
  computer and short lines are sometimes given to the wrong person. The user
  chooses the service and enters its key in Settings; you cannot.
- Pass `perSpeaker` to give each speaker their own caption track instead. Each
  speaker's captions go to the unlocked text track with their name and use that
  track's text default; a track is made for anyone without one, with their
  caption style as its default. Do not pass `trackId` as well. Naming a numbered
  speaker later renames their track, or moves the captions to the track that
  already has that name.
- The user's tracks may not be named after the speakers. With `perSpeaker`, pass
  `speakerTracks` to choose: speaker name to track id, such as
  `{"Speaker 1": "track-3"}`. Speaker names are only known after transcription
  (`get_transcript` shows them), so ask the user which track each person uses.
- Captions already on the destination track are not touched unless you say so.
  Where new captions would overlap them, pass `existing: "replace"` to remove the
  old captions there, or `existing: "keep"` to add only the new captions that fit
  around them. Without it, an overlap adds nothing: ask the user which they want
  first, since the speech would have to be transcribed again.
- With footage access, `get_transcript` returns the words with times without
  changing the project, which helps find a moment by what is said.
- Each caption is a title clip. Restyle all captions on a track at once with the
  `apply_title_style` edit (or the older `style_caption_track`), every caption in
  the project with `apply_title_style` and `scope: "project"`, or one speaker's
  captions with `set_caption_speaker`. `apply_title_style` on a plain title
  restyles the other plain titles the same way.
- To fix a caption's words, use `set_title` on that clip; to retime it, use
  `trim` or `move` edits.
- `export_captions` saves the captions as an `.srt` file (asks the user first).
- `add_captions` adds cues you write yourself, in timeline seconds. Its
  `by_speaker` option places them on a track for each speaker in the same way.
