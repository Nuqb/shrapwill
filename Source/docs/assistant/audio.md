# Audio

## Volume and fades

- Clip volume is `gainDb` (-60 to 24 dB) and fades are `fadeIn` / `fadeOut` in
  frames, set with `update_clip_properties`.
- Volume over time uses the `gainDb` keyframes, for example a dip under a voice:
  `{"keyframes":{"gainDb":[{"at":0,"value":0},{"at":1,"value":-12},{"at":6,"value":-12},{"at":7,"value":0}]}}`.
- A muted track (`set_track` with `muted`) silences everything on it.

## Evening out loudness

- `level_audio` measures every clip with sound on the given tracks (or clips)
  and adds volume changes that bring loud and quiet passages toward one level.
  It replaces the older automatic normalize option on those clips.
- For background music under speech, ducking on the voice clip lowers other clips
  while it plays: `{"audio":{"ducking":true,"duckAmount":12}}`.

## Cleaning up sound

The `audio` property group holds the Audio tab: `denoise`, `reverbReduction`,
`windRemoval`, `hiss`, `dehum` (50 or 60 Hz), `deess`, a ten-band `equalizer`,
`pitch` in semitones, channel mode and balance, and voice filters and characters
from `search_catalog` kind `voice_presets`. `describe_properties` with the word
`audio` lists their ranges.

## Finding pauses

`find_silences` reports quiet stretches of clips as timeline frame ranges. See
the remove-pauses recipe in the workflows topic.

## Music and sound effects

Find bundled music and effects with `search_catalog` kinds `music` and
`sound_effects`, then place them with `add_library_media`. Audio files the user
names by path are imported with `import_media`.
