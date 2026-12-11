# Local title import

Shrapwill imports downloaded title designs (`Download/<folder>/title`) and text
animation presets (`Download/<folder>/resTextAnimation`) as layered `TitleTemplate`s
(`crates/core/src/model/title_template.rs`). Converted designs, their media, fonts and
cover images live only in the external content pack; nothing ported is written to Git,
`src/features/preview/ported/assets` or the executable. Downloaded folders are only read,
and remote preview URLs in their metadata are never fetched.

## Running the import

```
node scripts/import-source-titles.mjs --dry-run --inventory --report dry.json
node scripts/import-source-titles.mjs [--root <pack>] [--limit N] [--packs a,b] [--force]
node scripts/import-source-titles.mjs [--root <pack>] --force-changed
```

- The pack root is `--root`, then `SHRAPWILL_CONTENT_PACK`, then
  `H:/Video Editing/Shrapwill Content`. Downloads come from `--source`, then
  `SHRAPWILL_SOURCE_DOWNLOADS`, then the editor's configured download folder.
- FFmpeg is `--ffmpeg`, then `SHRAPWILL_TEST_FFMPEG`, then `ffmpeg` on `PATH`; `ffprobe`
  is taken from the same folder.
- `--kinds title,animation` limits the folder kinds. `--media-cache <file>` reuses media
  measurements between runs (developer convenience; keyed by path, size and time).
- The import is resumable. Manifests (`manifests/titles.json`, `manifests/fonts.json`)
  are flushed every 25 designs and only then journaled in `journal/titles.jsonl` or
  `journal/text-animations.jsonl`; journaled folders are skipped unless `--force`.
  Entries are replaced by id or by source folder, so re-running never duplicates them.
- `--force-changed` re-imports only journaled folders whose support (status, reasons,
  ignored effects or animations) would differ from their manifest entry. Each journaled
  folder is first converted without storing anything (media are probed, not hashed); only
  changed ones are imported again. Use it after the renderer learns to draw more.
  `--packs`/`--packs-file <names.json>` with `--force` re-imports an explicit list.
- `--dry-run` writes nothing to the pack. `--inventory` rewrites the design records of
  `docs/imported-title-inventory.json` (installed text-style records are kept).
- `--styles` runs the older installed static text-style import into
  `src/features/library/catalog/titles.json`; it is unchanged.

Run `npm run test:titles` for the importer unit tests.

## What is converted

Only the root `Data/` design is read; the `All/`, `16_9/` and `9_16/` folders are
aspect duplicates and are skipped. Every folder yields one manifest entry:

```
{ id, name, category: {id, path}, cover: {sha256, ext}, source, template?, support }
support = { status: 'ready' | 'partial' | 'unsupported', reasons, ignoredEffects,
            unsupportedAnimations }
```

`id` is `title-<folder slug>-<sha256(folder name + design bytes)[0..10]>`. `category`
maps the design's categories onto `catalog/title-categories.json` by id, then by name,
preferring the deepest non-"Trending" shelf. Text animation presets are filed under
Title Effects. Unsupported entries have no template; the library shows them disabled
with their reason.

### JSON designs (`Data/data.json`)

A `TlbTitleClip` whose `subTimeline` holds tracks of clips. Tracks are drawn in order
(later tracks on top). Times are ticks of 10,000,000 per second.

| Clip                                       | Conversion                                                                                                                                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| type 4 text (`scriptBuf`)                  | Text layer; runs from `TextData` (font, size, bold, italic, fill, border, shadow), global `Gradient`, `Glow`, `Layout` alignment and spacing, `Background` as a rounded rectangle layer behind the text |
| type 1 media (`filename`, `alphaFilename`) | Media layer; the matte is measured (see below)                                                                                                                                                          |
| type 8 effect layer                        | Not representable; its effects are reported as frame effects (partial)                                                                                                                                  |

The `video/effect/transform` effect supplies `Position_x/y` (canvas fraction, y down),
`Scale_x/y` (percent of the canvas-fitted size) and `Rotation` (degrees, same sign as the
template's clockwise rotation). Keyframes in `paramMapList` and `pipBuf.OpacityKeyFrame`
use clip-local seconds (some designs offset them by 3600 s; that offset is removed).
Interpolation 1 is linear, 6 holds, 7 is a cubic curve whose derivatives are value units
per second; other eased codes become smooth curves with flat tangents. Other effect GUIDs
are kept on the layer as template effects, which the renderer reports as ignored.

### XML designs (`Data/data.xml`)

Nested `TimeLine` elements with property bags. Classes: `{FC850F8E…}` media,
`{4E03287E…}`/`{9FA01DBA…}` captions, `{79611D62…}` vector (Lottie) layers, which are
unsupported. Layer timing is `Render.RangeFrameNumber` at `Render.Framerate`; placement
is `Transform.CenterPoint`, `Transform.ResizeScale` and `Transform.Angle`. Captions are an
escaped `NLETitleArray`; older captions store `Title` and `FontName` as UTF-16BE hex.
Media nodes list `Absolute.FilePath` and `kAlphaVideo_FullHDDataFilepath`; which one is
the matte differs between designs, so it is measured.

### Shared rules

- Colors are stored as `0xRRGGBB` integers in both formats (the installed text-style
  configs use COLORREF instead).
- Text size: the stored box width matches the drawn width of the widest line (plus any
  background padding). Runs are measured with the actual font advances (a small local
  OpenType reader, `font-file.mjs`) and scaled to fit, capped by the box height. Leading
  or trailing blank lines and edge spaces move the anchor so the visible characters keep
  their stored position.
- Fonts: pack fonts (`Font/`) are matched by full, typographic, legacy or PostScript
  name, stored once by SHA-256 and listed in `manifests/fonts.json` and the template with
  the family, style and weight read from the font's name and OS/2 tables. Installed
  Windows fonts are referenced by family only. Names compare by letters and digits of any
  script (CJK names included); localized style words ("Negreta", "cursiva", "Normal") are
  also tried in English, then trailing style words are dropped one at a time. A font that
  neither the design nor Windows has is taken from any other downloaded design or font
  pack that ships it (and stored like a pack font). Still-missing fonts make a design
  partial; nearly all of those are fonts no download ships (for example Poppins, Source
  Han Sans CN, OPPOSans, Noto Sans).
- Paint: face blur (`TextBlurRadius`/`BlurRadius`), border blur and border gradients are
  kept on the run (`blur`, `border.blur`, `border.gradient`; a layer's passes use the
  first run's blur). A face texture image with fill mode 0 (stretched over the text) or
  1 (tiled at its size) is stored as a blob and becomes `texture`; animated texture loops
  (mode 2) and border or shadow textures are reported.
- Matte detection: three frames of each file are sampled at 64 px; the file whose bright
  pixels are neutral or green-only is the matte. The renderer reads a matte's brightest
  channel, so gray and pure-green mattes are both fully opaque where lit. WebM media
  (VP8 or VP9) decodes with its alpha plane through the matching libvpx decoder.
- Hollow text (face disabled, border enabled) keeps the run's opacity and stores
  `fillOpacity: 0`, so only the full border (and its shadow) is drawn.
- Animations: fades (`Fade1`, built-in caption fades, ratios of the clip) become opacity
  keyframes. Animations the renderer draws keep their identifier as `inAnim`/`outAnim`
  (preset code, or the name for caption presets such as "Type Writer"); clip-level ones
  given as shares of the clip become an intro over the first share and an outro over the
  last. Supported: `MG_2d_01/02/04/05/06/07/08/09/10/13/15/16/20/21/22/23/25/32/33/40/41/42/43`,
  `Char_Cursor_02` (typed without the cursor bar), "Type Writer", "Random 2", and the whole-text
  "Left/Right/Up/Down Dir Insert", "Push", "Erase", "LinearWipe" and "Round zoom out"
  (`layer-common.mjs` lists the ids; keep it in sync with `animators.rs` and `blocks.rs`).
  Any other animation keeps its identifier so the renderer reports it, and the design is
  partial.
- Poster time is when every layer has finished its intro, capped at 90% of the length.

## Support status

- **ready**: everything in the design is converted.
- **partial**: the design renders, but some effects, animations, fonts or details are
  drawn simplified or omitted; `reasons`, `ignoredEffects` and `unsupportedAnimations`
  list them.
- **unsupported**: a required part cannot be drawn (missing media, vector layers, image
  sequences, unreadable data, or a template that would fail validation). No template is
  stored and no substitute design is offered.

## Verification

`scripts/source-titles/verify.mjs` draws a deterministic stratified sample (format ×
media/text × animated/static × single/multi-run) from a dry-run report, imports it into a
scratch pack, renders five candidate frames per design with
`cargo run --release -p cutline-core --example title_frames`, composites them over the
cover's background color and compares them with the cover using FFmpeg SSIM. A design is
journaled `verified` when its best SSIM is at least 0.6 and at least 0.02 above the SSIM
of drawing nothing; otherwise `failed`, with the scores in the reason.

Latest run (60 sampled, 59 rendered; one cover could not be decoded): 24 verified,
35 failed. Best-frame SSIM: 23 at 0.90 or more, 22 at 0.80–0.90, 11 at 0.70–0.80, 2 at
0.60–0.70, 1 below 0.60 (mean 0.859 against 0.802 for drawing nothing; 35 of 59 beat
the blank frame). Verified by stratum: JSON with media 13/17, XML with media 5/8, JSON
text 6/16, XML text 0/8, text animation presets 0/10. Text-only designs on a flat
background score close to the blank frame even when the text matches, and the covers of
text animation presets and many text designs show different sample words than the
template, so a failed SSIM there is not always a wrong render. Visual review of the
sample showed correct placement, fonts and colors for most designs; the systematic
differences are listed under Known gaps.

Targeted runs on designs with the matte, WebM, hollow-text, animation, blur, gradient,
texture and font gaps (same sample before and after the renderer and importer learned
them): 64 designs, 32 of 55 rendered verified before and 40 of 64 after (mean best SSIM
on the common 55: 0.841 to 0.857; 5 of 8 VP8 designs now verify); and 52 designs, 26 to
31 verified (mean best 0.840 to 0.852).

## Dry-run counts

All 3,277 title folders and 88 text animation presets (3,365 entries):

| Kind                   | ready | partial | unsupported |
| ---------------------- | ----: | ------: | ----------: |
| Title designs          | 2,189 |   1,068 |          20 |
| Text animation presets |    60 |       0 |          28 |

Most frequent reasons: ColorBlur effect (166), background textures (66), ColorGlitch and
Ray Scan effects (60 each), unavailable fonts (42, none of them shipped by any download or
installed), Allpurpose Adjust and Logo Ray Scan effects (38 each), Glow effect (33) and
multi-color fills (32). Unsupported text animation presets use transitions or animators
the renderer does not implement, or have no data. The full lists are in `docs/imported-title-inventory.json` (`summary`,
`topIgnoredEffects`, `topUnsupportedAnimations`, and one record per design).

## Known gaps

- Effect GUIDs, frame-wide effect layers, 3D text, curved paths, animated texture loops,
  border and shadow textures, caption shapes and animations outside the supported list are
  not drawn. Runs of one layer share the first run's face and border blur.
- The newer animators follow each preset's name and preview motion; they are not
  frame-exact. "Typing Cursor 2" types without drawing its cursor bar.
- Background padding units are approximated; text with a background box may be sized
  slightly small.
- XML `LineSpace` values do not match the covers in any unit tried, so XML captions keep
  the default line pitch; character spacing is read as percent of the font size.
- Only the root design is imported; the 9:16 variants are not offered separately.

## Title navigation

`catalog/title-categories.json` preserves the current local English category
tree, ordered by ascending `list_order`: Title Effects, then Title Templates, with their
text types and nested WordArt colors and Social Media types. Regenerate it with
`node scripts/import-source-title-categories.mjs`; override the input with
`SHRAPWILL_SOURCE_CATEGORIES` if needed. Runtime reads only the compiled catalog and has
no dependency on an installation of the source editor.

`titleCategories.ts` maps existing Shrapwill designs into this hierarchy without changing
their saved styles or rendering. Pack titles carry their category id. `TitleCollection`
shows the built-in designs first, then pack titles, 120 cards at a time with "Show more";
covers load as cards scroll into view. Adding a pack title is one undoable
`add_template_title` edit whose clip lasts the template's length; the library preview
passes the template to `preview_title`. Existing titles, saved projects and their
identifiers are unchanged.
