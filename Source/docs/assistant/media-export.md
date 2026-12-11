# Media, projects and export

## Media

- `import_media` imports files from full paths the user gives you and returns the
  new media ids. It does not place them: add them with `add_clip` edits (the
  overview shows each track's clips so you can find a free spot).
- Missing media (marked `missing` in the overview) can be pointed at a file with
  `relink_media`.
- `replace_clip_media` swaps one clip's footage for a file and keeps its timing.
- `retime_clip` changes speed (0.1 to 16 times), reverses, or applies a speed
  ramp of up to 16 `[position 0..1, speed]` points. It renders new media, so it
  takes a moment, and `ripple` moves later clips to follow the new length.
- You cannot browse the user's folders. Ask the user for full paths (with `ask_user`
  in the built-in chat).

## Projects

- `save_project` saves in place, or to a new full path ending in `.cutline`.
- `list_recent_projects` lists recently opened projects with their full paths; use
  it to find a project the user names.
- `open_project` opens a `.cutline` file; `new_project` starts an empty project
  with a size and frame rate. Both ask the user about unsaved changes first.
- Project size and frame rate of the open project change with the
  `project_settings` edit; the name with `rename`.

## Export

- `export_video` renders the timeline, or a frame range, to a file at a full
  path the user chose, and waits until it finishes. The extension chooses what
  is written:
  - `.mp4`, `.mov`, `.mkv` or `.webm`: video. `codec` is `h264` (default),
    `hevc` (H.265, smaller files) or `vp9`; `.webm` holds only `vp9`, and
    `.mp4` and `.mov` hold `h264` or `hevc`. `gpu: true` encodes on the
    graphics card when it supports the codec (H.264 or H.265 on NVIDIA, Intel or
    AMD); otherwise the software encoder is used.
  - `.mp3`, `.m4a`, `.wav` or `.flac`: the timeline's sound alone, 48 kHz
    stereo. `.wav` and `.flac` are lossless.
  - `.png` or `.jpg`: one frame, `frame` or the playhead.
    `resolution` is the short edge in pixels (720 or 1080); omit it for the
    project size. The long edge is at most 1920 pixels. `quality` is `draft`,
    `balanced` (default) or `high`; for `.mp3` and `.m4a` it picks the bit rate.
- Exports can take minutes; progress shows in the chat.

## App settings

`change_setting` changes a few app preferences when the user asks: the accent
colour theme, Ctrl + wheel zoom anchor, keyboard shortcuts, the caption
transcription provider and language, and rebuilding preview media. API keys and
the agent's own settings are entered only by the user.
