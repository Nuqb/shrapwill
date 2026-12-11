# Video overlay recipes

Internal import notes. Downloaded VideoOverlay packs (overlays, video effects and media
transitions) are compiled into recipes stored in the external content pack. Their media
never enters git, `src/features/preview/ported/assets` or the executable.

## Definitions

`filter.xml` roots that are not a single GPU program are labelled by
`definitionStatus` in `scripts/source-video-overlay.mjs` (used by
`import-source-effects.mjs` and the overlay importer) instead of the former blanket
`multi-pass-definition`:

| Root                        | Status                                    |
| --------------------------- | ----------------------------------------- |
| `<VideoOverlay>`            | `videooverlay`                            |
| `<SensetimeSticker>`        | `requires-face-landmarks` (out of scope)  |
| `<Astral>`                  | `astral`                                  |
| `<SVGOverlay>`              | `svg-overlay`                             |
| `<ImageAlphaTrans>`         | `image-alpha-transition`                  |
| `<LutFile>`                 | `lut`                                     |
| no / several `<ConfigFile>` | `no-gpu-config` / `multi-pass-definition` |

`node scripts/import-source-video-overlays.mjs --relabel-effects-inventory` rewrites only
the formerly mislabelled rows of `docs/imported-effects-inventory.json`.

A VideoOverlay names a color video (`<VideoFile>`), a top-level `<BlendType>` and usually a
`<MultiLayer>` `.ml` file with one `<Layer File=... AlphaLayer="1" BlendType=.../>`. The layer
video is a packed matte: green is the color layer's alpha; in transitions red switches from
the outgoing to the incoming scene (measured on downloaded packs: red stays 0 in overlays,
steps 0 to 1 in transitions while green covers the frame). Variants:

- `Name_L0#RRGGBB.mp4`: a solid color layer whose alpha is the packed matte `Name_L0.mp4`.
- The layer file equals the color file: the video carries only the matte (switch only).
- No `.ml` layers: a single video, possibly with its own alpha (VP6A FLV, MOV).
- `<Resolution>` variants and `BlendType` 100/101 are not mapped yet.

## Blend mapping

Compositing reuses the original `filter/3_Allpurpose_BlendMode` program unchanged (its
blend library, `texResize` contain-fit and main), with packed-layer macros substituted for
`INPUT1`/`INPUT2`, the same technique as the shipped Metallic Silver recipe. Parameters:
`Premultiplied=0`, `OverlayOpacity=100`, `Opacity=100`, `TexWidth/TexHeight` = video size.

`Blend` ids follow the program's `BlendFunc`: 0 normal (`d*(1-a)+s`), 2 multiply,
6 lighten, 8 color dodge, 9 linear dodge (add). The ids observed in packs coincide with
that numbering and match their content (dust/border packs use multiply, light leaks and
flares lighten/dodge/add on black).

- With a matte layer, the layer's own `BlendType` selects the mode (0 in nearly all packs,
  6 in a few). The top-level value is not used there: 705 transitions declare 2, yet their
  midpoint frame is opaque white with full green coverage while red switches scenes;
  multiply would expose the cut, normal hides it as intended.
- Without a matte, the top-level `BlendType` selects the mode.

Transitions composite the overlay over the red-switched scene (the earlier in-repo media
compositor applied it to the outgoing scene only; already shipped recipes are unchanged).
The red switch falls back to the half-way cut outside the contain-fitted video area; at
progress 0 and 1 the result is exactly the outgoing and incoming scene.

## Content pack

The importer writes through the shared pack module `scripts/source-pack/` (blobs under
`content/<sha[0:2]>/<sha>.<ext>` with `writeBlobSync`, `manifests/{overlays,effects,transitions}.json`
as `{version:1, entries}` with `upsertManifest`, which adds or replaces entries by `kind`,
and `journal/<category>.jsonl`). Recipe textures reference media as `{sha256, ext}`:
`files` is the original compressed video (native export reads it unchanged) and
`browserFrames` are playback extracts: lossy WebP at quality 90, longest side at most
1280 pixels, at most 120 evenly spaced frames per video (`playbackFrameOptions` in
`source-pack-media.mjs`). The pack's `thumbnail.png` is stored as the entry's `cover`
for the library. Original `filter.xml`, `.ml` and the blend program are stored as
`sources`.

Imports resume: entries are written to the manifest in batches of ten and only then
journaled `imported`; a pack whose latest journal status is `imported` or `verified` is
skipped on the next run, so an interrupted run is restarted with the same command.

At runtime the editor merges these manifests with the compiled recipes (compiled kinds
take precedence). Native export resolves blob references to verified absolute pack paths
(`transition_sources.rs`, `render/original_resources.rs`); the helper reads them in place.
A missing pack or blob leaves the preset unavailable; saved projects that use one still
open, show the notice, and cannot be exported until the pack is installed.

## Commands

```
SHRAPWILL_CONTENT_PACK=<pack> node scripts/import-source-video-overlays.mjs --dry-run
SHRAPWILL_CONTENT_PACK=<pack> node scripts/import-source-video-overlays.mjs --overlays 10 --effects 2 --transitions 10
SHRAPWILL_CONTENT_PACK=<pack> node scripts/import-source-video-overlays.mjs --all
SHRAPWILL_CONTENT_PACK=<pack> node scripts/video-overlay-pack-test.mjs
```

`--all` imports every importable pack of every group (resumable). `SHRAPWILL_SOURCE_DOWNLOADS`
selects the download folder; `SHRAPWILL_FFMPEG`/`SHRAPWILL_FFPROBE` may point to installed
tools when the repository binaries are LFS pointers. `port-source-transitions.mjs` reaches the media
importer for every inventory entry without a shader and writes those recipes to the pack.

The pack test renders every pack recipe with the production WebGL fragment wrapper, checks
transition endpoints and visible overlay output, and journals `verified` packs.
`SHRAPWILL_TEST_CONTENT_PACK=<pack> cargo test -p cutline-core transition_sources` checks
that every recipe in a pack parses natively and that its media resolves.

## Dry run (November 2026 downloads)

| Group                            | Status                                   | Packs          |
| -------------------------------- | ---------------------------------------- | -------------- |
| overlays                         | importable                               | 484            |
| overlays                         | gpu-program (other importer)             | 70             |
| overlays                         | videooverlay-unmapped-blend:100          | 1              |
| effects (filter, resFilterNew)   | importable                               | 11             |
| effects                          | videooverlay-resolution-variants         | 1              |
| effects                          | astral                                   | 2              |
| effects                          | lut / gpu-program / no-filter-definition | 372 / 1600 / 8 |
| transitions (unported inventory) | importable                               | 830            |
| transitions                      | no-filter-definition                     | 53             |
| transitions                      | no-glsl-source                           | 17             |
| transitions                      | svg-overlay                              | 10             |
| transitions                      | shader-program (shader porter)           | 3              |

Arstickers (`requires-face-landmarks`, 84) are relabelled in the effects inventory only.
A 22-recipe sample (10 overlays, 2 effects, 10 transitions) used about 690 MB of pack
storage (31 MB per recipe) with lossless 1080p playback frames. With the lossy 1280-pixel
frames the same sample uses 242 MB (11.0 MB per recipe): 51 MB of playback frames
(2.3 MB per recipe) and 191 MB of original videos, covers and sources. All 22 recipes pass
the pack render test. About 1,325 importable packs therefore need roughly 15 GB.
