# Workflows

Step-by-step recipes for common requests. Adapt them to the project you see.

## Remove pauses from a talking clip

1. `get_project_overview`; find the clip with speech.
2. `find_silences` on it (raise `thresholdDb` toward -30 for noisy recordings,
   `minSeconds` 0.4 to 0.8 for natural pacing).
3. Keep a few frames of breath: shrink each range by about 3 frames at each end.
4. Working from the **last** range to the first, `split` at the range end and the
   range start, then `delete` the middle piece with `ripple: true`. Splitting a
   linked video also splits its audio. Re-read the overview if ids are unclear.
5. Tell the user how many pauses were removed and how much time was saved.

## Captioned vertical cut for social media

1. `project_settings` edit to 1080×1920 (keep the frame rate).
2. Reframe each video clip: set `scale` so the picture fills the height
   (`1920 ÷ clip height × width ÷ 1080` is a starting point) and adjust `x` to keep
   the subject centred. With footage access, check with `view_frames`.
3. `generate_captions`, then style the caption track with `style_caption_track`
   (large bold text, lower third).

## Montage cut to music

1. Place the music with `add_library_media` or `import_media` + `add_clip`.
2. Choose cut points: steady intervals (for example every 2 seconds) or, with
   footage access, moments from `view_frames`.
3. Add or trim clips on the main track so cuts land on those frames; add
   `apply_transition` sparingly (short `dissolve`).
4. `level_audio` on the music track if clips have their own sound, or mute those.

## Intro title over the first shot

1. `add_title` with a `cinematic` or `plain` style at frame 0 and the user's text.
2. Give it an in and out animation from `search_catalog` kind `animations`.
3. Keep it 3 to 5 seconds with a `trim` edit.

## Consistent look across clips

1. Pick a filter with `search_catalog` kind `filters`.
2. `apply_filter` with every video clip id in one call.
3. Adjust exposure on clips that look different with
   `update_clip_properties` `grade.exposure`.

## Background music under speech

1. Add the music on an audio track spanning the video.
2. Set its `gainDb` around -18, `fadeIn` and `fadeOut` about one second.
3. Turn on `audio.ducking` on the speech clips, or key the music's volume down
   while people talk.

## Export a finished video

1. Confirm the timeline with `get_project_overview` (no missing media).
2. Ask for the destination path if the user did not give one.
3. `export_video` with the path and any resolution or quality they asked for.
