# Look: colour, filters, effects and motion

## Filters and video effects

- `apply_filter` applies a colour look from `search_catalog` kind `filters` to
  one or more clips, replacing any previous filter. Strength is 0 to 1.
- `apply_video_effect` applies an effect from kind `video_effects` (glitch,
  shake, blur, distortion and more). The effect `None` removes it.
- `add_effect_layer` adds an effect clip that changes everything below it for a
  stretch of time. Only items with a `layer` value can be layers.
- Apply **Letterbox Bars** to one clip, or add it as an effect layer above a
  sequence. Each black bar covers 12.8% of the picture height by default.
  Set `effectKnobs` through `update_clip_properties` to change the height per
  bar (0–50%), slide-in switch, slide-in seconds, slide-out switch, and slide-out
  seconds, in that order. Both switches default to 0 (off). Each duration ranges
  from 0.05 to 5 seconds and defaults to 0.5. For example,
  `{"effectKnobs":[15,0,null,1,0.75]}` starts with 15% bars and slides them
  away over the last 0.75 seconds of the effect range. When both animations
  exceed the available time, their durations shorten proportionally.
  In the Basic panel, enabling either slide reveals its duration and preset
  picker in the Animation section below. Set `letterboxCurves` to choose the same presets as the Keyframes tab for
  either slide. For example, `{"letterboxCurves":{"in":{"ease":"bounceOut"},"out":{"ease":"easeIn"}}}`
  gives the entrance a Bounce and the exit an Ease in. Both default to Ease in
  and out. Saved custom curves use `{"ease":"custom","curve":[x1,y1,x2,y2]}`.
- Transitions: `apply_transition` with an id from kind `transitions`. A
  transition belongs to the later of two touching clips on the same track, and
  is shortened automatically when the clips are too short.

## Manual colour and picture

Use `update_clip_properties` with a patch; `describe_properties` lists every
property with its range. Common ones:

- Basic colour: `brightness` (-1 to 1), `contrast` and `saturation` (0 to 2, 1 is
  neutral), `warmth`, `tint`.
- Grading: the `grade` group, for example `{"grade":{"exposure":0.5,"shadows":0.2}}`.
- Picture: `x`, `y` (pixels from the centre), `scale`, `rotation` (degrees),
  `opacity` (0 to 1), crop fractions, `cornerRadius`, and `blendMode` from kind
  `blend_modes`.
- Mirror with `{"video":{"flipHorizontal":true}}`.

## Motion

- Preset motion: the `animation` property holds in, out, loop or combo presets
  from kind `animations` and their length in frames, for example
  `{"animation":{"inPreset":"<id>","outPreset":"","keyframe":"","frames":20}}`.
- Keyframes: the `keyframes` property animates values over time, for example a
  slow zoom: `{"keyframes":{"scale":[{"at":0,"value":1},{"at":5,"value":1.2,"ease":"sineInOut"}]}}`.
  Times are seconds from the clip's start. Eases include `ease`, `easeIn`,
  `easeOut`, `sineInOut`, `expoOut`, `backOut`, `bounceOut`, `elasticOut` and
  `hold`; empty is linear. Setting a value's keyframes replaces that value's
  previous keyframes.
- Speed changes are not a property: use `retime_clip`.

## Stickers, templates and library media

- `add_sticker` imports a sticker from kind `stickers` and places it.
- `insert_template` inserts a split-screen layout from kind `templates`; replace
  its placeholder footage with `replace_clip_media` or `replace_media` edits.
- `add_library_media` adds bundled music, sound effects, elements and
  backgrounds.
