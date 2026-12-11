# Clip motions, text animations, audio, elements and backgrounds

`scripts/import-source-motion-media.mjs` reads downloaded resource packs (read-only)
and writes the external content pack (`docs/architecture.md`, "Content pack"). No
imported media enters Git, `src/features/preview/ported/assets` or the executable.
`docs/imported-motion-media-inventory.json` is the generated classification used below.

```
node scripts/import-source-motion-media.mjs --downloads <download folder> \
  [--root <pack>] [--only motions,text,music,sfx,elements,backgrounds,voice,portrait] \
  [--sample <n>] [--dry-run] [--inventory <file.json>]
```

The run is resumable: a pack whose latest journal record is `verified` and whose
manifest entry exists is skipped. Blobs are content addressed and written once;
manifests are rewritten atomically every 25 entries. Failures are journaled with a
reason and retried on the next run.

## Motions (`manifests/motions.json`)

| Source                                                | Count | Result                                                                     |
| ----------------------------------------------------- | ----- | -------------------------------------------------------------------------- |
| `resClipMotion` with `Data/data.json` effect chains   | 53    | clip In/Out motions with Bezier keys                                       |
| `resClipMotion` older XML (`MotionEffectList` + path) | 30    | 29 clip motions; `Motion_In_Wham` fails (path has 359 points for 117 keys) |
| `resClipMotion` with `filter.xml` (shader programs)   | 314   | not imported here; listed in the inventory for the shader importer         |
| `resTextAnimation` transform effect chains            | 26    | title motions (`titles: true`)                                             |
| `resTextAnimation` other kinds                        | 62    | entries with an `unavailable` reason (see below)                           |

Entry shape (same keys as `import-source-animation.mjs` `motionPreset()`):

```json
{
  "id": "motion:clip:Motion_In_Bounce_to_zoom_in_1",
  "name": "Bounce Zoom1",
  "scene": "animation_scene_in",
  "category": "In",
  "titles": false,
  "duration": 2,
  "animation": null,
  "source": { "pack": "28_Motion_In_..." },
  "curves": {
    "Scale_x": [
      {
        "time": 0,
        "value": 10,
        "interpolation": 1,
        "leftDerivative": null,
        "rightDerivative": 50,
        "leftDerivativeY": null,
        "rightDerivativeY": null
      }
    ]
  }
}
```

Times are seconds; values use the bundled preset units (Position 0..1 with 0.5
centred and y down, Scale and Opacity in percent, Rotation in degrees). The scene
comes from `element_sub_type` (2801/2701 In, 2802/2702 Out, 2803 clip Combo).

### Clip Animation tab listing

`scripts/import-clip-motion-panel.mjs` runs after this importer and
`source-script/import.mjs`. It writes one `motion:clip:` entry per downloaded
`resClipMotion` pack, so the clip Animation tab lists the same In, Out and Combo set as
the original editor:

- keyframe motions keep their curves;
- a pack whose script translated into a runnable recipe gets `shaderKind` (the recipe,
  family `motion`, stays in the same manifest; preview and export run it as a timed pass
  on the clip's picture, over the In/Out edge or, for a Combo, the whole clip);
- anything else keeps an `unavailable` reason shown as the tile's tooltip.

Every entry carries the pack's `thumbnail.png` as `cover` and `previewVideo.mp4` as
`preview`. A project stores a combo in `animation.comboPreset`; older projects load
unchanged.

December 2026 downloads (572 packs): In 348 (60 keyframe, 178 shader, 112 unavailable),
Out 147 (22, 81, 44), Combo 75 (10, 46, 19). The unavailable ones mostly need mesh
geometry (`FloatPtr`, 48) or have no scripted program (45).

### After Effects layout motions

114 packs draw an After Effects (Bodymovin) layout through the host's "AE Bodymovin
Json Node" (`7D320877-…`): the script builds `GetFolderPath()` + `<name>/16x9/data16x9.json`
(or reads `data16X9`-style string parameters) and picks a file by output aspect (16x9,
4x3, 1x1, 3x4, 9x16). `scripts/source-script/ae-bodymovin.mjs` resolves the paths at
import time and turns each composition into one stage (`ae-layout.mjs` reads layers and
keyframes, `ae-glsl.mjs` writes the shader); the aspect choice stays a run-time select on
`originalResolution`. Supported: image, video, solid and nested-composition layers with
2D/3D transforms (default 50 mm camera), eased, held and spatial keyframes, opacity,
closed masks and the common blend modes. The placeholder image (`img_0.jpg`, not shipped)
is the clip; videos twice as tall as their composition's shape carry coverage in the
lower half. The layout's span is stretched over the motion's duration. A recipe holds at
most seven textures, so aspects whose media would not fit reuse the nearest kept layout.

108 of the 114 run. The rest: too many media files or inputs (4), layer effects (1) and
a missing layout file (1). Overlay videos follow the layout frame rate; in a few packs
(for example Shine In) the original preview advances its light overlay somewhat faster.

### Bezier keys

`interpolation` is a bit set: 4 means the key leaves on a cubic Bezier, 8 means it
arrives on one (1 alone is linear). For the segment from key A to key B
(`dt = B.time - A.time`):

- leaving handle: time `A.time + A.rightDerivative * dt`, value
  `A.value + A.rightDerivativeY * (handle time - A.time)`;
- arriving handle: time `A.time + B.leftDerivative * dt` (a fraction of the same
  segment, measured from its start), value `B.value - B.leftDerivativeY * (B.time - handle time)`;
- a side without its bit uses the key itself as the control point; for linear keys
  the derivatives are slopes and are ignored.

These rules were fitted to the packs' own preview videos: for "Bounce to zoom in 2"
the measured scale at 1.52/1.68/1.84/1.92 s is 23.0/36.3/62.7/84.0 and the
conversion gives values within 2.5 (unit test
`bezier_handles_follow_segment_fractions_and_speeds`). Treating `leftDerivative`
as an influence measured back from B (the After Effects convention) makes that curve
dip far below zero, which the preview does not show.

`model/animation/motion_pack.rs` converts keys to normalized cubic segments;
`render/animation.rs` samples Bezier segments adaptively until every midpoint and
quarter point is within 0.2% of the curve's value range (tests check the linear
interpolation stays within 1% on 4001 points, and that FFmpeg evaluates the
generated tree like the curve). Curves without Bezier keys keep the original
expression, so the 69 bundled presets render exactly as before.

### Older XML motions

`MotionEffectList` gives per-key `scaleX`, `scaleY` (fractions), `alpha` (percent),
`rotate` (degrees) at `KeyFrame` times 0..1. `MotionPositionList` is a spatial
Bezier path: anchors are every third point (`P0, out, in, P1, out, ...`, the last
leaving handle may be omitted) and anchor _k_ is reached at key _k_; position is
sampled 16 times per segment with the curve parameter linear in time and every
curve is simplified to linear keys within 0.2% of its range. "Expansion" checked
against its preview shows the same left-to-centre path. Most of these packs name a
`motionEffect.frag` shader; it is not reproduced (transform only).

### Text animations not imported as motions

Shown disabled with the reason on title clips:

| Kind                                                          | Count | Reason shown                                                             |
| ------------------------------------------------------------- | ----- | ------------------------------------------------------------------------ |
| type 5 motion-graphics template (`stringParam` = template id) | 26    | Animates text with a motion graphics template that is not available yet. |
| type 3 per-character (`charXml`)                              | 10    | Animates individual characters, which titles do not support yet.         |
| type 2/4 built-in program (GUID)                              | 21    | Uses a built-in text animation program that is not available.            |
| effect chain with a text effect program                       | 5     | Uses a text effect program that is not available.                        |

The motion-graphics template ids (for the title template importer) are under
`textAnimations[].motionGraphics` in the inventory, for example
`27_text_in_Appearing_Verbatim -> MG_2d_09`.

## Music and sound effects (`manifests/audio.json`)

`{id, role: "music" | "sound-effect", name, category, categories, duration, file, cover}`.
Sources: `audio` (`--only music`; `element_sub_type` 601 is music and 602 a sound
effect), `resSoundEffectTransition` (`--only sfx`, `Data/audio.mp3` or the single
audio file) and `resAudioSound` (`--only sounds`, which stores MP3 data as
`Data/downloadCommonCfg.cof`). The audio container is detected from the file's first
bytes, so blobs get their real extension. `categories` keeps every listed category
except listing feeds, pricing tiers (Premium, Free, Limited Free) and internal test
labels; `category` is the first. The Audio tab lists Music and Sound effects with these
categories, and an item appears under each of its categories. Duration is probed
locally with FFprobe. `--refresh` re-reads verified packs, which updates names, roles
and categories without duplicating blobs; an entry whose id changes replaces the
entry from the same source pack.

## Elements and backgrounds (`manifests/media.json`)

`{id, role: "element" | "background", name, category, duration, width, height,
hasAlpha, file, cover}`; 32 elements and 13 backgrounds. `hasAlpha` is the WebM
`AlphaMode` header flag. Elements are VP8 and backgrounds VP9; FFmpeg's built-in
decoders drop the alpha plane, so export names `libvpx`/`libvpx-vp9` for such inputs
(`media/webm.rs`). The preview plays WebM directly in the webview, which keeps alpha.

Library items are added through `add_content_media` as normal media clips that
reference the blob path; saved projects keep that path.

## Voice effects (`audioeffect`)

Mapped onto existing presets in `src/features/audio/presets.json`; parameters are
the downloaded defaults, and each maps to the preset's fixed DSP:

| Pack                                                                                                                                                             | Preset                                | Conversion                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Big Room / Small Room / Lobby                                                                                                                                    | `large-room` / `small-room` / `lobby` | ReverbType 1/0/2 at ReverbLevel 5 -> multi-tap `aecho` presets                                 |
| Echo, voice_change_echo                                                                                                                                          | `echo`                                | EchoDelay 350 ms, EchoGain 0.5 -> `aecho=0.8:0.8:350:0.5` (exact)                              |
| Phone                                                                                                                                                            | `telephone`                           | band-limit -> 300-3400 Hz                                                                      |
| corridor, cave, church, desert, forest, glacier, rain, roadside, wind, electrical, megaphone, phonograph, radio, walkie-talkie, rotating, trembling, haas, vinyl | same-named filter                     | default levels are the fixed preset; vinyl's noise layer is not added                          |
| child, man, woman, deep, helium, evil, robot, robot2, water                                                                                                      | character                             | fixed pitch/character DSP (child +5, man -3, woman +3, deep -5, helium +10, evil -7 semitones) |
| circular                                                                                                                                                         | unavailable                           | circular panning with position/speed controls has no equivalent preset                         |

Non-default parameter values are not representable; presets apply their defaults.

## Portrait effects (`backgroundremoval`)

The 10 packs whose `filter.xml` uses `<HumanSegment>` are listed in the inventory
(`portraitSegmentation`): Afterimage 1, Clone 1, Clone Ghost, Clone to Left, Human
Border and Paper Stroke 01/02/04/05/06. They need clone, afterimage, border or
texture stages around the segmentation mask, so they are left to the shader effects
importer rather than mapped onto the bundled segmentation model alone.
