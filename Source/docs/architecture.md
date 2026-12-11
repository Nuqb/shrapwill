# Architecture

Shrapwill is a Windows desktop application. Editing runs locally: React presents the editor, Rust owns projects and undoable editing, and bundled FFmpeg processes media. Optional update checks contact public GitHub Releases; projects and media are never uploaded. There is no hosted application backend, account system, database, or telemetry. The Rust desktop engine is a local application layer, not a server.

The effect inspector caches capabilities for each loaded recipe. It follows picture inputs through intermediate passes, checks how the shader samples picture coordinates, and detects clocks, animated curves and timed textures. The optional motion shader wraps picture samples and leaves auxiliary texture coordinates intact. Local shake and wave can use the same compositor through a render-only recipe. Camera motion controls share shader adaptations between the browser and native recipe loaders. With edge fill disabled, the compositor moves the positioned clip on a transparent canvas. The Loop effect clock repeats a one-second cycle. Both ways divides the cycle into two movements with opposite directions. Each effect keeps its original clock and direction by default.

Letterbox Bars samples the selected keyframe curves once per frame in preview
and once per frame of each native export slice. Both paths send the resulting
height percentage to the same shader. Slide timing follows the trimmed effect
range and includes its last visible frame.

## Asset favorites

Asset and inspector favorites are local editor preferences. The library and inspector share a store in `services/assetFavorites`, keyed by asset family and identifier. Favorites views filter their catalogs before paging and reuse the same cards for previewing and applying assets.

Imported effects, filters, text styles and transitions are named `fx_<name>_<hash>`. Earlier versions
used another prefix for the same hash. `transition_sources::saved_kind` and `title_styles::saved_style`
translate built-in identifiers when a project or saved title is read, and `services/importedIdentifiers`
does the same for favorites and artwork. Content-library identifiers stay as stored, and the importers
reuse them. `scripts/source-paths.mjs` reads personal import locations from the git-ignored
`config/source-editor.local.json`.

## Application updates

`features/updates/useAppUpdates` coordinates startup checks and the existing
save/discard prompt. `services/desktop/appUpdates` owns the update UI state and
uses the existing desktop command boundary. Components only present that state.
The webview's network policy stays restricted. Native `updates` commands contact
the configured GitHub repository. The only other network uses are opt-in:
speech work in `src-tauri/src/speech` (see "Auto captions and saved titles"),
meaning optional Whisper model downloads and cloud transcription when the user
chooses a service and supplies their own API key; and the AI agent in
`src-tauri/src/assistant` (see "AI agent"), which sends chat requests to the
provider the user chooses (Anthropic, OpenAI, Google Gemini, or an
OpenAI-compatible server such as a local Ollama) with the user's own key.
The bridge for outside AI apps (see "Local AI apps bridge") makes no network calls;
the outside app talks to its own provider.

The independent `crates/updater` library validates Ed25519-signed manifests,
strict version and repository constraints, bounded HTTPS downloads, SHA-256
digests, and allowlisted portable package paths. Its streaming readers and writers
use fixed buffers rather than loading application/media binaries into memory.
The public key is compiled from `config/updates.json`; private keys are excluded
from Git and source archives. Release automation signs exact manifest bytes and
publishes the feed after its artifacts.

Portable updates extract into a fresh immutable version directory and atomically
switch the stable launcher's reference. Earlier versions and running sessions
remain intact. Installed updates and explicit portable restarts use an embedded
Windows helper that waits for the owning editor to exit itself. Native handoff
rejects unsaved work without confirmation and active media jobs. No installer or
helper terminates the owning editor to force an update. See [updates.md](updates.md)
for publishing, key handling, recovery and validation limits.

## Interface

The custom title library previews a saved preset by applying the same title insertion
to a temporary project. The native renderer retains up to four animated sample plans
for frame requests. The player and timeline share a modal title editor that commits
wording and layered text slots through one existing title edit.

The Effects library looks up one reference photo per category in
`features/library/art/effect-photo-catalog.json`. Photos ship in `public/effect-photos`.
The category list is text-only. Cards for footage-based effects use the category's photo. The All view uses each
effect's home category, including Shake for shake presets listed in multiple groups.
Presets with cover art show the cover at rest. Video overlays and the graphic
presets listed in `effect-artwork.json` play over a plain matte when browsing samples.
Visible cards render the effect using a shared WebGL texture.
The sample player uses the same local image when there is no selected picture
clip. Selecting footage still previews the effect directly on that footage.

Range exports pass an optional pair of timeline frames from the export dialog to the native export job. The renderer intersects its usual intervals with the requested half-open range. Compositing and mixing use the original timeline coordinates so effects and audio envelopes keep their timing.

Range exports pass an optional pair of timeline frames from the export dialog to the native export job. The renderer intersects its usual intervals with the requested half-open range. Compositing and mixing use the original timeline coordinates so effects and audio envelopes keep their timing.

The export dialog (`features/export`) keeps its choices in `exportOptions.ts`, remembered in local storage, and sends the renderer a file format, codec, quality and encoder. The format decides what `render::export_frames` writes (`media::ExportKind`): video intervals encode with the chosen codec and are joined into MP4, MOV, MKV or WebM; audio intervals read only audible clips, draw no picture and are joined into MP3, M4A, WAV or FLAC; a still renders one frame losslessly and saves it as PNG or JPG. GPU acceleration picks the detected NVIDIA, Intel or AMD encoder for H.264 or H.265; the desktop app tests each one at startup with a 256-pixel frame.

The home screen loads the header, project controls and desktop session first. The
first project mounts the editor workspace and loads its preset catalogs and optional
content pack. Returning home keeps that workspace mounted. The player creates its
WebGL compositor when a render plan first contains clips and reuses it for later edits.

The timeline cursor menu shares tool state with customizable keyboard shortcuts.
Directional selection includes clips on unlocked tracks and returns to Select after one use.
Clicking a member of a selection picks that clip alone. Dragging it moves the selection together.
Pointer zoom preserves
the frame under the cursor. Quick text inserts an editable title at the playhead.
The 3D text preset draws offset glyph layers in the shared title renderer.
The project-title dialog stages name and destination changes until Apply.
Choosing a new file saves a copy and switches the active save location.
File → Project Settings edits the canvas size and frame rate as one undoable change.
Frame-rate conversion rounds shared cut boundaries together and preserves source offsets in seconds.
Export follows the project aspect ratio within the encoder's 1920-pixel side limit.

The main desktop window uses an integrated header instead of native title-bar
decorations. `app/layout/WindowControls` presents minimize, maximize/restore and
close through `services/desktop/window`. Empty header regions use Tauri's native
drag regions, including double-click maximize/restore. Close requests still pass
through the existing native close guard and unsaved-project prompt. The home
overlay leaves this header exposed so window controls remain available.
The editor compares editable project content with the opened or last saved state
after edits, undo, and redo. Background thumbnails, proxies, waveforms, and title
renders are excluded. Recovered work prompts for a save until it is saved.

Everything that expands or collapses shares `features/motion/expandCollapse.ts`:
`useCollapse` for inline regions, `detailsMotion` for `<details>` sections and
`dropdownMotion` for menus and panels that drop open from a button (upward with
`data-expand="up"`). One timing, mirrored by the `--expand-*` CSS variables and the
`.expand-chevron` indicator class, keeps them consistent.

Custom dialogs, context menus, tooltips and floating notices share `features/overlays/motion.ts`.
The React ref animates entrance and releases live controls immediately on close;
an inert, accessibility-hidden snapshot preserves the brief exit visual without
delaying focus restoration or retaining event handlers. Snapshot IDs are removed,
scroll positions are preserved, and reduced-motion preferences skip both animations.
Native Windows file dialogs retain their operating-system transitions.

The partial title import is described in `imported-titles.md`.
The sticker library is a separate local folder beside the application, not part of
the executable or update packages; `src-tauri/src/stickers.rs` reads its catalog and
resolves only catalog-listed files. Placing a sticker imports it as ordinary media
and applies the core `add_sticker` edit. See `imported-stickers.md`.
Templates are bundled instead: `templates/` holds the Split Screen catalog, layouts and
generated cell images, compiled in through the generated `src-tauri/src/template_bundle.rs`
(`src-tauri/src/templates.rs`). `prepare_template` only reads the bundle, writes needed
cell images to the app cache and probes them; the frontend applies the core `insert_template` edit, so a template is one undo
step. `replace_media` swaps a single clip's media. See `imported-templates.md`.
Clip picture features shared by preview and export: blend modes (`model/blend.rs`,
`render/blend.rs`, `preview/blend.ts`; formulas kept identical, preview blends
against a copied backdrop), keyframes (`model/keyframes.rs`, evaluated by the
export transform filter in `render/picture_transform.rs` and `preview/keyframes.ts`; each key's
curve toward the next key comes from the shared preset table in `model/keyframes/easing.rs` and
`preview/easing.ts`, or from drawn `custom` handles; export writes linear, smooth and hold as exact
expressions and samples other curves into 48 straight pieces in `render/animation.rs`), shape
masks (`model/shape_mask.rs`, converted to frame masks in the render plan) and
effect layers (media-less clips with an original effect; export renders the layers
below to an intermediate file and runs the effect helper on it in
`render/ported_export.rs`, preview processes a canvas copy in `preview/effectLayer.ts`).
`preview/pictureTransform.ts` and `render/picture_transform.rs` apply scale and rotation around the clip's anchor, round the cropped picture's corners, and sample subframe transforms across the shutter angle and phase. Export evaluates a transform once per frame in Rust (`render/expression.rs`, `render/picture_motion.rs`) and passes FFmpeg's `perspective` filter a short table of corner positions for just the canvas area the picture passes through. Animated opacity is computed on a single pixel and multiplied in, and fixed motion blur averages one warp per shutter sample with premultiplied alpha. Only keyed shutter settings, whose sample count changes over time, still evaluate per pixel. Older projects retain the original three-sample exposure. Footage Motion Blur uses adjacent decoded frames before compositing. Its preview and export share the temporal filter in `render/footage_blur.rs`. The preview uses a clip-local cache entry and the original audio player. Existing projects without an explicit vertical scale use the original scale multiplied by the saved height multiplier. Path Curve draws position keyframes over the paused timeline preview.
The paused player uses the preview geometry to hit-test visible clips in draw order. A click on the picture enables its selection outline and transform handles. Timeline selections clear the handles. Moving or resizing a clip previews a draft and commits one properties edit. Inspector title drafts use the native title frame renderer and its bounded frame cache. Shape-mask drafts use the same native placement calculation as the committed render plan. Crop and Zoom uses a bounded snapshot of the decoded source frame when the player has it at the requested time. On a cache miss a local decoder prepares the frame before the dialog opens. The optional crop preset is saved with the clip properties.
Split-screen layouts use frame-anchored clip masks (`model/clip_mask.rs`): the
preview paints them in `features/preview/clipMask.ts`, export rasterizes the same
shapes in `render/clip_mask.rs` and multiplies layer alpha in the FFmpeg chain.
Preset cards and empty-project sample playback share fourteen bundled, generated
photographic sources under `src/features/library/art/assets`. Cards wait for
image decoding before creating their textures; native playback extracts the same
1280×720 JPEGs into `preset-demo-photos-v3`. A stable preset-key selection keeps
card and player photos aligned; transitions use two different neighboring entries.
The optional native sample index defaults to zero for older callers and accepts
only embedded catalog entries. Actual selected footage still supplies
filter/effect previews when available. Generation prompts are in `preview-photos.md`.
Offline imports follow the configured local download folder in its settings file
or the explicit SHRAPWILL_SOURCE_DOWNLOADS override. Incremental refreshes retain
existing compiled presets and saved identifiers. `refresh-source-transitions.mjs`
adds sanitized resource records; the transition porter retains prior programs and
imports new self-contained shaders. New media-only recipes (VideoOverlay overlays,
effects and transitions) are written to the external content pack, never to git or
the executable; see `imported-video-overlays.md`. Native recipes may reference pack
media by absolute path; the GPU helper opens them in place.
The generated native asset lookup embeds only renderable program dependencies,
including retained saved presets; disabled payloads stay out of the executable.
Transition scene captures use mirrored-repeat sampling in both WebGL and the
native GPU helper, so motion outside the picture retains image detail instead
of stretching a single edge into stationary lines. Source filters/effects,
auxiliary masks/LUTs and intermediate render targets keep clamped sampling.
`npm run test:transitions` checks every selectable ported transition at 61 phases
for unintended horizontal/vertical line collapse; the two explicit midpoint
stretch equations remain allowed only at that phase.
`validate-source-compilation.mjs` checks all imported stages in WebGL; the original
port reference test can use an isolated browser and compare production ANGLE frames
with `--production-only`. Unadapted or failed programs stay unavailable.
`scripts/import-source-titles.mjs` converts downloaded layered title designs and text
animation presets into `TitleTemplate`s (parsers and conversion in
`scripts/source-titles/`), stores their media, fonts and covers in the external content
pack, and writes `manifests/titles.json` with a ready/partial/unsupported support record;
`--styles` still appends supported static paint treatments to the shared title catalog.
`TitleCollection` merges pack titles (`packTitles.ts`, `usePackTitles.ts`,
`PackTitleCard.tsx`) with the built-in designs; adding one sends a single
`Edit::AddTemplateTitle`, and library preview passes the template to `preview_title`
(which now prepares layered titles with FFmpeg so media layers appear). Optional title
paint is rendered by the existing native SVG pipeline for preview and export.
`TitleCollection` and `TitleCategoryNavigation` present the imported title hierarchy from
the sanitized `catalog/title-categories.json`; `titleCategories.ts` maps existing
designs to those groups. The offline category importer uses the source editor's current
local cache and numeric display order, including nested and empty categories.

`src/App.tsx` composes providers and the shell. `src/app/useEditorController.ts` coordinates focused state, session, action, command, model, and lifecycle modules. The controller is internal to the workspace; it is not a second authoritative editing model.

The editor context value changes on every render, including each playback frame. Library cards therefore read their actions from `features/library/LibraryActionsContext.tsx` (stable callbacks plus the selected clip, preset tuning and title preset) and the library drag session's stable handlers, are memoized, and `PresetCollection` rebuilds its grid only when the visible items change. Hovered cards keep their cover or thumbnail on screen until the live preview has drawn a frame (`PresetArt`'s `onPainted`, a sticker video's `playing` event); sample photos are decoded once in `art/samplePhotos.ts`, and `VideoTexture` decodes a few frames ahead while animating and releases them when idle. Choosing a preset keeps the player's current picture until the new plan is ready.

- `app/state`: local UI state and stable refs.
- `app/session`: snapshots, project operations, import coordination, playback commands, and unsaved-change handling.
- `app/actions`: user actions with editing guards and desktop-service calls.
- `app/commands`: shortcut dispatch tables grouped by purpose.
- `app/lifecycle`: desktop events, recovery intervals, keyboard listeners, and preferences.
- `app/layout`: shell, menus, notifications, and adapters for feature widgets.
- `features/library`, `projects`, and `export`: their respective views and forms.
- `features/settings`: category cards, appearance preferences, the Timeline page (Ctrl + wheel zoom anchor, stored by `services/timelineZoom.ts` and read by the timeline on each wheel zoom), and shared dialog focus management. `services/themes.ts` owns the ten accent definitions and local preference storage; startup applies the saved theme (orange by default) before rendering. Themes affect interface accents only, with dark surfaces and media/project colors preserved.
- `features/timeline`: lane/clip views, toolbar, context menu, sizing/selection coordination, and pointer gesture sessions. Box selection keeps its geometry in `marquee.ts` (pure, tested) and its pointer session in `useMarqueeSelection.ts`. Gap highlighting (`gaps.ts`) finds the empty stretch around a lane click and closes it with the core's existing `move` edit.
- Player speed (`services/playbackSpeed.ts`, `features/preview/PlaybackSpeed.tsx`) is a local viewing preference: `usePreview` scales its playback clock by it and the compositor sets each media element's `playbackRate`; it never reaches the project or export.
- `features/fields`: `NumberField`, the shared typed-number box that keeps the text being edited (so it can be cleared) and reports only complete numbers.
- `features/preview`: images that reach WebGL textures are created by `previewImage.ts` (CORS-enabled, since local files are served from the asset origin); a plain `new Image()` there makes the GPU upload fail. Scrollbars are styled once in `styles/responsive.css`; `scrollbar-width`/`scrollbar-color` must not be set, because WebView2 then draws the system scrollbar instead. render loop, bounded WebGL/media-player compositor, color helpers, and player views.
- `styles`: ordered sections of the original stylesheet. `style.css` imports them in cascade order.

`services/desktop/client.ts` is the low-level IPC/dialog/asset boundary. `subscriptions.ts` owns event registration and late-unsubscribe cleanup. `bridge.ts` is a compatibility re-export for existing widgets; add new IPC implementations in the service layer. Hooks coordinate effects; view markup should not acquire new direct IPC calls or embedded business validation. Some older inspector/settings components still need extraction, as documented in the audit.

Title clip transforms and compositing use the picture controls in the Video tab.
The Transform header keys scale, position and rotation together at the playhead.
Static title layout and paint are validated as part of
`TitleFormat` and recorded by the same undoable title edit. The shared native
title renderer draws anchored text, glow and curved paths before rasterizing once
per settings and canvas size. Optional perspective maps the raster into a
same-size canvas using premultiplied-alpha interpolation. The preview and export
use that cached image. Layered titles retain their native text-slot editing.

## Local desktop layer

The portable entry point `App/shrapwill.exe` is a small Windows launcher built from `scripts/launcher`. It resolves `current-release.txt`, forwards arguments, and starts the selected editor beside the bundled media tools. `scripts/tauri.mjs` publishes only successful release builds through `scripts/release/publish.mjs`: content-addressed executable names preserve running sessions, integrity checks precede publication, and an atomic reference switch makes each completed release current without editing shortcuts. This local build/publication mechanism does not update independently installed copies.

`src-tauri/src/main.rs` registers commands and starts Tauri. `runtime.rs` configures local paths, encoder capability probing, and native close events. `state.rs` defines session, snapshot, and event data. `session.rs` prepares render assets and publishes snapshots. It adds media and artwork paths to the webview's asset scope only once per run, because Tauri resolves each path on disk and a busy drive would otherwise delay every edit. `project_store.rs` handles portable references, recent projects, and atomic saves.

### Content pack

Optional preset media lives in an external content pack, never in Git or the
executable. Its root is `SHRAPWILL_CONTENT_PACK`, otherwise the persisted
`content-pack.json` setting in the app data folder, otherwise
`H:/Video Editing/Shrapwill Content`. The pack may sit on a slow drive, so reads are
kept off the interface's critical path: `content_manifest` returns each manifest as raw
JSON bytes after a header check (the interface parses it once); blobs are hashed without
holding the verification lock so lookups run in parallel; `content_cover` copies a
verified cover once into the local cache (`pack-covers/`) and serves it from there; the
system font scan used by title rendering runs once per process, started in the
background at launch; and `preview_title` runs off the main thread. The layout is:

- `content/<first two hex digits>/<sha256>.<ext>`: write-once blobs addressed by
  the lowercase SHA-256 of their bytes. Fonts are ordinary blobs.
- `manifests/<kind>.json` for `titles`, `effects`, `transitions`, `overlays`,
  `motions`, `audio` and `media`: `{version: 1, entries}`. Entries refer to media
  only through `{sha256, ext}` objects.
- `manifests/fonts.json`: `[{family, style, weight, sha256, ext}]`.
- `journal/<category>.jsonl`: importer records `{pack, status, reason?, at}`.

`crates/core/src/content_pack.rs` owns the read side. It validates hash and
extension syntax, resolves canonical paths only inside the root, verifies each
blob's SHA-256 before first use and keeps a bounded record of verified files
(re-checked when size or modification time changes). The record persists across
sessions as `pack-verified.json` in the local cache folder
(`content_pack/record.rs`, `verified.rs`): `{version, root, entries: [[name,
length, modified nanoseconds]]}`, at most 65,536 entries. It is read once before
the first blob lookup, discarded when it names another pack root, and rewritten
atomically on a background thread a couple of seconds after new verifications, so
lookups never wait for it. Losing it only means blobs are hashed again.
`content_pack::active()` is
the process-wide pack installed by `src-tauri/src/content.rs` at startup and
used by native texture lookup: `render/original_resources.rs` keeps compiled
textures first and copies other `<sha256>.<ext>` names from the pack.
`commands/content.rs` exposes status, root selection, manifests, fonts and blob
resolution; a resolved blob is added to the asset protocol scope as a single
file, never the whole folder, and only once per run. `content_blobs` resolves a
whole texture set (up to 2048 blobs) in one request, verifying the blobs one after
another so a pack on a hard disk is read sequentially. `services/desktop/contentPack.ts`
loads manifests during startup and converts blob paths to webview URLs, caching
each path and URL until the pack is reloaded; `contentBlobUrls` sends only blobs
not already known in one `content_blobs` request. `ported/TextureUrls.ts`
resolves compiled assets first and all pack blobs of a texture set with that one
batched lookup, which `TextureInputs.ts` uses before decoding. A missing pack, manifest
or blob leaves the dependent preset unavailable with the existing notice; it
never prevents startup or alters saved projects.

The installed pack is the single resolver for every consumer. Layered titles use
it through `render/title_template/assets.rs` (`TemplateAssets` is implemented for
`ContentPack`; `PackAssets::active` adds FFmpeg), so choosing another pack root
reopens one pack for titles, textures and recipes and republishes the editor.
Title posters and cached preview frames are keyed by the blobs that were missing
when they were drawn, so installing the pack later redraws them.

Pack GPU recipes (entries of the `effects`, `overlays` and `transitions`
manifests, same shape as the compiled manifests but with `{sha256, ext}` texture
files and an optional `cover` thumbnail) are merged at runtime:
`transition_sources.rs` reads them from the active pack after the compiled-in
recipes (which keep precedence) and `original_resources.rs` turns blob references
into verified absolute paths for the native GPU helper; `ported/packSync.ts`
installs them in the frontend `registry.ts` after each pack load, and the
library lists them with their cover. Saved projects may name a recipe whose
pack is missing: validation accepts recipe identifiers (`[a-z0-9_]{1,64}`), the
preview draws the clip without it and the inspector shows the unavailable
notice, native rendering never substitutes another design, and export stops with
a message naming the affected clips.

`scripts/source-pack/` is the importer core. It reads downloaded packs without
modifying them, stores blobs atomically and once (`writeBlob`, `writeBlobSync`),
writes manifests atomically in a stable sorted order after checking that every
referenced blob exists (`writeManifest`, or `upsertManifest` to add or replace
entries by `kind`), and appends per-category journal records. `npm run
test:content-pack` covers it with temporary packs.

Motions, music, sound effects, elements and backgrounds from the pack:

- `manifests/motions.json` entries use namespaced ids (`motion:<source>:<slug>`)
  and keep source keyframes. `model/animation/motion_pack.rs` converts them to
  cubic Bezier curve keys (cached per installed pack); `AnimationSettings::valid`
  accepts a well-formed pack id even while the pack is missing, so such projects
  open and play without the motion. `render/animation.rs` keeps the original
  expressions for linear curves and samples Bezier curves adaptively into a
  balanced comparison tree. `commands::content_motions` returns the same samples
  so the preview (`features/preview/animation.ts`) matches export.
- `manifests/audio.json` and `manifests/media.json` list library items with
  `{sha256, ext}` files. `src-tauri/src/content_media.rs` (`add_content_media`)
  verifies the blob, probes it and adds it to project media under its display
  name; the project then stores the blob path like any imported file.
  `features/library/BundledLibrary.tsx` shows the sections and drags items to the
  timeline through the existing library drag session.
- WebM files with `AlphaMode` are decoded with libvpx in export
  (`media/webm.rs`, `render/encoding.rs`) so transparent elements composite over
  lower tracks.

`scripts/import-source-motion-media.mjs` fills these manifests; see
`docs/imported-motion-audio-media.md`. `scripts/import-sound-folder.mjs` adds a folder
of loose sound files (a downloaded SFX pack) to `audio.json` as sound effects; see
`docs/sound-folders.md`.

`commands/` groups IPC entry points into editing, projects, lifecycle, media, content, and rendering. Keep command names and serialized argument names compatible with TypeScript callers. They are local Tauri entry points, not HTTP routes. `jobs.rs` owns two bounded media-processing workers, a separate one-at-a-time metadata import lane, cancellation, and shared progress/completion event construction. Heavy conversion/export work cannot occupy the metadata lane.

## Rust core

Immutable waveform buffers use `Arc<[f32]>` internally while retaining ordinary
JSON arrays in project files. History moves previous states rather than cloning
them again and counts each shared waveform allocation once in its approximate
memory budget. Editing transactions and project version 1 are unchanged.

`crates/core/src/sync` owns typed snapshots and entity deltas. Every published
change has an interface sequence independent of the editing revision; opening,
creating, or recovering a project changes the session token. The desktop service
subscribes before startup, applies updates with structural sharing, rejects stale
messages, and requests full state after gaps or missing acknowledgements. New
UI calls opt into compact acknowledgements; existing command arguments and full
snapshot responses remain available to older local callers. Waveforms and
unchanged render entries are omitted from deltas.

`shrapwill-kernels` builds a compact playback interval index in native Rust for
preview plans with at least 32 clips. Only composition indices and subtree end
bounds cross the interface boundary; the player reads existing clip times and
performs a bounded tree lookup locally. Small browser-created source previews
retain the direct scan. The index preserves composition/preload ordering and
the existing player limit. There are no per-frame desktop calls. Color and
opacity calculations remain unchanged: the WebAssembly toolchain was unavailable
for this implementation, so no unbuilt browser module is required. Measurements
and validation limits are recorded in `rust-performance.md`.

`crates/core/src/model` contains the versioned project types, validation, editor history, clipboard, linked selection, magnetic rules, persistence primitives, and mutation groups. A command clones the current project, applies edits and magnetic normalization, validates, and commits once. Invalid or locked edits cannot partly update the project. Grouped tests cover these invariants.

`media/` separates child-process execution, metadata probing, preview preparation, settings, and disk-cache eviction. Commands launch binaries directly with argument arrays. Source files remain unchanged. Preview generation and export use cancellation tokens and bounded resources.

`render/` separates the normalized render plan, title rasterization, color/transition functions, and FFmpeg export. Titles and LUTs supply a shared representation for preview and export. Export uses an immutable project snapshot, renders from original media, and replaces the destination only after success. It cuts the timeline into bounded intervals (`render/interval.rs` builds the inputs and filter graph of one); `render/segments.rs` joins short neighbours into shared commands and runs several at once. See [export performance](export-performance.md).

Layered titles add an optional `Title.template` (`model/title_template.rs`, mirrored in `src/titleTemplate.ts`); titles without it serialize exactly as before. A template is a small timeline of text, media and shape layers with keyframed transforms (linear, hold, cubic Hermite), blend modes, editable text slots, and text animations (per-character animators in `animators.rs`, whole-text slides, wipes and zooms in `blocks.rs`, looked up by id in `motion.rs`). Text runs may draw hollow (`fillOpacity` 0), blurred, with gradient borders or with a content-pack texture image (`paint.rs` builds the passes, gradients, patterns and filters). It references media and fonts only by SHA-256 in the installed external content pack (`<root>/content/<2 hex>/<sha256>.<ext>`, resolved by `content_pack`). `render/title_template/` renders frames with resvg and pack fonts, decodes media layers through FFmpeg (VP8 or VP9 WebM alpha through the matching libvpx decoder) with a matte whose brightest channel is the alpha, and reports missing content or unknown animators instead of failing. `prepare_titles_with` writes a cached still poster that stands in for the title in the render plan; export streams rendered frames for each half-second interval into a lossless intermediate that replaces the poster as the layer source. `preview_title_frame` serves single frames from a bounded cache under `title-frames/`; the preview (`features/preview/TitleFrameCache.ts`) requests the frame at the playhead with one request in flight, keeps a small LRU of decoded frames and draws the poster until a frame is ready, redrawing paused frames when one arrives. `Edit::SetTitleSlot` changes one slot with normal undo history. `scripts/source-title-probe.mjs` is a read-only statistics tool for planning template imports.

The legacy title/filter/transition catalog lives in `features/library/presets.ts`; spatial/motion presets live separately in `features/library/videoEffects.ts`. Additions live in `features/library/catalog/*.json`. TypeScript imports them, and Rust compiles title/reveal definitions into `creative.rs` with a one-time parse cache; project files cannot provide catalog paths or rendering code. The catalog currently contains 84 titles, 186 filters, 156 transition cards and 137 video effects, with separate reset actions. The creative catalog is shared by the library and inspector. `PresetCollection` handles search and categories; thumbnail painting uses the preview color function. Title defaults live in `model/title_styles.rs`, with SVG design separate from rasterization/cache management in `render/title_svg.rs` and `render/titles.rs`. A static title's optional `TitleFormat` (`model/title_format.rs`: font, bold/italic/underline, spacing, case, alignment, vertical position, background, outline and shadow) is validated in the core, changed only through the undoable `set_title` edit, and drawn by `render/title_format_svg.rs`; an untouched format is not serialized, so older projects load and render unchanged. Title clips use a dedicated Titles / Video / Animation inspector (`features/inspector/title/`); the Animation tab reads separate In, Out and Loop shelves from the content pack. The text animation importer uses downloaded category metadata and the local shelf cache to preserve card order. Cards resolve covers on visibility and load a sample on hover. Transform motions use the shared curve renderer. Character and block animators run on the title's shaped glyphs during preview and export. GPU presets use the same timed shader passes for the preview and export. Typing stickers use content-addressed color and matte frames positioned against the shaped glyphs. Shader recipes can reduce the editable layer to line bounds and horizontal ink runs to drive letter motion. Native effects with custom host behavior can use a preset-specific visual reconstruction. Cards use a supplied swatch when available or render a sample on demand. Choosing a supported card commits one properties edit and auditions the selected timeline clip. New color fields have neutral serialization defaults. Preview shader setup and color/mask uniforms are isolated in `features/preview/shader.ts` and `picture.ts`; normalized reveal masks mirror `render/transitions.rs`; `revealDesigns.ts` derives browser mask formulas from the shared definitions. `TransitionArt` renders seven-frame source thumbnails through the playback shader paths without allocating media players. Transition placement remains an atomic core edit and shifts linked audio together with the incoming video.

Color filters and video effects are independent property groups. Filters change the color LUT; video effects use source-normalized mosaic, RGB separation, mirror sampling, and deterministic clip-local shake/wave coordinates, normalized vignette shading, and scan-line modulation in `features/preview/effects.ts` and `render/spatial.rs`. `render/encoding.rs` owns bounded FFmpeg thread/codec arguments. `render/segments.rs` prepares each export interval in its own working folder while up to three earlier intervals encode (one per six logical processors), then the coordinator joins them in order; effect helpers and models extracted for one interval are hard-linked into the next. Neutral color and no-op video operations are skipped; neutral video-only intervals use YUV compositing, while alpha-dependent treatments retain RGBA. See `docs/export-performance.md` for measured before/after results and the generated-media benchmark. `render/video.rs` owns the per-clip video chain and preserves effect → crop/scale → LUT → transition → rotation ordering. Both property groups have separate resets, remain core-validated/undoable, and serialize neutral defaults for old projects. With edge fill disabled, supported camera effects operate on the isolated, positioned asset in transparent project space before blending with the lower tracks. Attached effects store an optional half-open range in clip-local frames. Effect strength uses the shared property keyframe curves. Export slices at the range edges and samples shader strength at the project frame rate. No extra decoders, network service, or effect tracks are introduced.

Imports publish each new asset immediately after metadata probing via `imports.rs`; no thumbnail, waveform, or full-length conversion blocks its appearance or its editing metadata. Supported H.264/yuv420p MP4, 8-bit WebM, common images, and supported audio use the original path as their ready preview reference; originals remain immutable. `media/direct.rs` makes conservative codec/container/dimension decisions, and unsupported media still receive compatible previews in the background. `preview_jobs.rs` publishes only derived fields of an asset whose ID, source path, and project still match, so Undo/relink/project switches cannot resurrect or overwrite assets. Cancelling preparation leaves imported metadata usable. A per-cache-entry, cancellable lock prevents automatic and on-demand jobs from writing the same temporary files concurrently.

The import worker reserves each new asset before publishing it. Requests from the timeline or the artwork migration hook reuse that preparation at the same quality. Eligible 8-bit SDR H.264 footage that fits the preview dimensions can be repackaged into MP4 by copying its video stream. Stereo or mono AAC-LC can also be copied. Other audio is converted to AAC. Decoder failures and explicit proxy rebuilds use the regular encoder. The compositor starts ordinary clips with a smaller WebGL program and loads the full effects program when the first transition or video effect needs it.

Timeline artwork lives in `media/analysis/`. Video clips show a filmstrip of up to 400 evenly spaced frames, stored as chunk images of 25 frames each. Waveforms keep the loudest 16-bit peak per bucket at 8 kHz, about ten buckets per second, with 1,800 to 6,000 buckets per asset. They are decoded in segments of about one minute and streamed without buffering the decoded audio. Filmstrip chunks and waveform segments run as parallel media-tool processes, up to six per asset and at most half the CPU cores. Filmstrip chunks are queued first because they finish in seconds. On drives that do not report themselves as solid state (`media/storage.rs` asks Windows for the seek penalty; USB and network drives usually do not answer), waveform segments take turns when the movie header shows audio interleaved less than 1 MB apart, since each segment then streams its part of the file. Sparsely interleaved audio keeps its segments overlapping so the drive can order the seeks. Chunks over two minutes decode keyframes only, with `-discard:v nokey` so the demuxer skips other packets. For H.264 and HEVC MP4, M4V and MOV files longer than two minutes, `mp4_index.rs` reads the movie index once (sync samples, sample sizes and chunk offsets). Each chunk then reads only the keyframe nearest each tile from disk and pipes it as Annex B to one media-tool process that scales and tiles the frames, so a long recording is read at a fraction of its size. Fragmented or unusual files fall back to the media tool's own demuxer. On Windows, chunks above 1280×720 in pixel count first try D3D11 hardware decoding. Smaller chunks use bounded software decoding to avoid GPU initialization overhead. A chunk that still fails is retried in software with every frame decoded. An undecodable chunk shows the poster thumbnail. Media with sparse keyframes repeats neighbouring frames. Finished pieces advance job progress, are cached individually and are reported through `Preparation::partial`, at most every 200 ms. `preview_jobs.rs` publishes each update, so the timeline fills in while the job runs. `MediaAsset.analysis` records the chunks and `MEDIA_ANALYSIS_VERSION`. `app/session/useMediaArtwork.ts` requests `prepare_media_artwork` once for media whose artwork is older. That job regenerates the thumbnail, filmstrip and waveform without transcoding a playback proxy. The timeline draws only tiles and bars near the visible part of each clip (`features/timeline/clipArtwork.ts`). Waveform bars use a 42 dB scale relative to the asset's loudest peak, so quiet recordings remain readable. This does not change audio gain.

A decoder error requests `prepare_compatible_preview` explicitly, as does rebuilding/changing preview quality. The original remains intact. Source preview resolves the replacement file from the current asset and preserves playback position/pause state across that replacement. Import completion reports only file addition; preparation has its own background job.

## Editing and playback data flow

Timeline mode switches are independent: magnetic editing keeps the main video
sequence gapless, Auto Ripple shifts following unlocked content during insertion,
trim and deletion (overlay inserts, pastes and trims ripple on the edited tracks and carry linked clips),
and timeline snapping attracts clip edges, keyframe diamonds and the playhead to
clip edges and keyframes (`snapTargets` in `features/timeline/geometry.ts`)
within eight screen pixels. Auto Ripple is a default-off project setting and is
included in compact state updates. Connected clips (`model/connected`, also a
default-off project setting) runs after those rules: clips on other unlocked tracks
move by the same amount as the main-track clip under them, clips over a gap or a
removed clip land at the cut, linked groups move together, and an edit is rejected
if connected clips would overlap. `model/timeline_rules` coordinates ripple edits
with magnetic normalization and rejects new same-track placement overlaps before
history commits. Existing project overlaps and explicit transitions remain readable.
`features/timeline/geometry` bounds zoom and scroll extents to project duration plus
a small tail. Filter source previews use a draggable, keyboard-accessible comparison
divider; the compositor draws filtered and bypassed color treatments from the same
media frame using scissoring, with shared media players and separate cached LUTs.

Workspace panels use `layout/panelSizing.ts` to fit saved widths/heights to the available content area, preserving a usable preview instead of imposing a fixed library-width cap. `PanelDivider` provides pointer capture, keyboard resizing, cancellation and unmount cleanup through `panelDrag.ts`; `usePanelBounds` tracks window/container changes. Preferences retain the requested sizes so temporarily smaller windows can recover their previous layout. The inspector and its divider appear only for a selected clip. Project information is a read-only, focus-contained dialog under View → Project info, with editing shortcuts suspended while it is open. Titles, Transitions, Filters and Effects use the same independently scrollable vertical category sidebar beside their results. Repeated click/double-click instruction banners and the Titles toolbar's Add title button are removed; title preview, double-click/drag insertion and the add-title shortcut retain their behavior. All preset cards omit implementation badges.

A user action sends a typed local command to Rust. Rust returns/emits a snapshot, and the session hook updates the interface. During pointer motion or slider dragging, local draft state provides immediate feedback. Release commits one undoable operation. A gesture session owns its pointer/key listeners and removes them on release, cancel, project change, or unmount.

`features/libraryDrag` coordinates internal media/title pointer gestures independently of WebView2's native Windows file-drop handling. Its session uses a movement threshold and pointer capture, shows a floating name and an in-lane placement outline, and resolves frames from the lane's current bounds and zoom. Locked/incompatible lanes and headers reject placement; release calls the existing actions for one core-validated edit. Escape, lost focus, pointer cancellation, and project changes dispose the gesture. A simple click retains source preview. HTML images cannot initiate a competing native image drag; external Windows imports still use the unchanged desktop subscription.

SDR 8-bit HEVC MP4 recordings now try the native decoder just like H.264 originals. The existing decoder-error path creates a compatibility preview on machines without HEVC support. HDR/10-bit media remain on the conservative conversion path. Background job labels distinguish thumbnails/waveforms from compatible playback preparation. A cold-cache check of the reported 101.46-second, 669 MB HEVC phone recording measured 73 ms to publish its asset and 982 ms to display its timeline picture with an actual mouse drop, without a full video conversion; these are measurements on this machine, not universal timing guarantees.

The player consumes the render description, maintains one playback clock, decodes only active/upcoming media within the player limit, and releases unused resources. Timeline views filter clips to the visible horizontal range. Recovery autosaves run every 30 seconds after changes. Closing goes through the custom save/discard/keep-editing dialog and then cancels background work.

Clicking a library title requests `preview_title`, which builds an isolated title-only project using the core's insertion defaults and the project's dimensions/frame rate. It prepares the same title raster and render plan used by timeline playback without touching the session or undo history. The source preview owns its frame/play state; transport controls and playback shortcuts operate on that source while timeline seeking or clip/track selection returns to the project. Pending preview results only replace their own still-selected source, so switching titles, inserting, or changing projects cannot reopen a stale preview. Double-click and drag retain normal insertion behavior.

Transitions, filters, and effects also use rendered source previews. Single-click never edits the project; double-click or the player's explicit Apply action uses the existing core-validated editing actions. `loadPresetPreview` coordinates all rendered source requests (including titles) with request IDs, so dismissed or superseded responses cannot reopen a preview. Filter/effect previews clone one prepared selected render clip, replace their property group, omit timeline transitions, honor the selected clip’s audio/mute and fade settings, and limit the playback window to five seconds. The clip retains its full duration so an artificial preview endpoint cannot move its audio fade. Without a prepared selection, `preview_preset` uses `render/demo.rs` to produce an isolated render plan from two bounded 1280×720 local PNG sample scenes; transitions use two overlapping shots. The sample cache contains only two reusable images, no fonts or external media. Source transport/shortcuts use `sourcePlayback.ts`, and the playback clock resets for every request while retaining the separate timeline playhead. Card views show artwork and names only.

## AI agent

The optional AI agent edits the open project from a chat panel. Model calls go
through `src-tauri/src/assistant` because the webview cannot reach the network; it
keeps the keys in Windows Credential Manager, streams replies over a Tauri channel,
and converts between provider formats. The loop itself runs in
`src/features/assistant`, where it uses the same editor controller, actions and
desktop services as the interface. Its tools are capabilities registered by domain.
The agent edits a draft copy of the project held beside the user's (`Session.draft`),
so the user keeps editing while it works. A three-way merge in `model::merge` applies
the agent's changes on accept as one undo step, keeping the user's version wherever
both changed the same thing; until then the review bar and review mode show the
proposal with its changes highlighted.
Typed coverage maps and tests fail when a new action, editor action, settings page,
desktop command, `Edit` variant or clip property is not reachable and documented.
See [assistant.md](assistant.md) for the request flow, privacy rules and the
checklist for new features.

### Local AI apps bridge

Outside AI apps (Claude, Codex, Cursor, VS Code, Windsurf and any other MCP client)
can use the same tools through `shrapwill-mcp.exe` (`crates/mcp`), an MCP server they
start over stdio. It is off until the user turns on **Use Shrapwill from other AI
apps** in Settings > AI agent.

- `crates/mcp` speaks MCP through the official `rmcp` SDK, which answers both the
  stateless 2026-07-28 revision (`server/discover`) and older clients (`initialize`).
  It lists tools, manual resources and instructions from `mcp-catalog.json`, which the
  app writes from the capability registry (`src/features/assistant/external/catalog.ts`),
  so listing tools never starts Shrapwill.
- A tool call goes over a local named pipe to the running app, starting it detached
  if it is closed. The pipe (`\\.\pipe\shrapwill-mcp-<hash of the data folder>`)
  rejects remote clients, and the first message must carry the random token from
  `mcp-bridge.json` in the user's data folder, replaced each time the app starts
  listening. `crates/mcp-bridge` holds the shared message types and file names.
- `src-tauri/src/mcp/bridge.rs` passes each call to the interface as an `mcp-request`
  event; `McpHost` runs it with the same `executeTool` checks as the chat, in the
  agent's draft, and answers through `mcp_reply`. Approvals appear in Shrapwill. One
  agent works at a time (`assistant/activity.ts`), so outside calls and the chat never
  edit the draft at once. Turning the setting off stops the listener and deletes both files.
- Release builds embed the server (`scripts/prepare-mcp.mjs`, `src-tauri/build.rs`);
  the app copies it to `mcp/shrapwill-mcp.exe` in the data folder, so AI apps' settings
  survive updates, and update packages need no new file. A copy an AI app is still
  running is renamed aside and deleted later.
- `src-tauri/src/mcp/clients.rs` adds or removes one `shrapwill` entry in each AI app's
  settings when the user clicks Add, keeping comments and other entries, backing the
  file up first and leaving files it cannot read untouched. Claude Code is changed
  through its own `claude mcp` command.

## Extending the project

The optional download helper lives in `scripts/asset-downloader` and builds
separately with `scripts/build-asset-downloader.mjs`. It matches calibrated screen
icons and directly clicks arrows after a hover-state recheck, with a timeline pixel
watch that stops further input on changes. An optional slower mode selects only the
verified `Download Now` context-menu command using Windows accessibility data.
It sends bounded local mouse input to the source editor. It has
no project/editing IPC, network client, or account access. See `asset-downloader.md`.

Video-effect browsing uses the sanitized `catalog/effect-order.json` snapshot,
generated by `scripts/import-source-effect-order.mjs` from the source editor's local category
tree and read-only cached resource pages. `presetOrdering.ts` retains category
membership and deduplicates All. Library and inspector pickers use the natural
name ordering in `src/displayOrder.ts`. Paged collections sort before pagination.
Programs without cached placement appear under Other imported effects; local presets
appear under Shrapwill. The source editor is not consulted at application runtime.

The effect import also inventories downloaded body-effect resources and retains
specific source categories in the library. Audio preset/parameter metadata is
inventoried separately by `scripts/inventory-source-special-effects.mjs`; it does
not register playable processors. See `docs/imported-filters-effects.md` for source
availability and the remaining audio/body adapter requirements.

Put editing invariants and validation in the Rust core, desktop I/O in services/commands, stateful coordination in a focused hook, and visual sections in feature components. Make every new user-facing feature reachable by the AI agent and describe it in `docs/assistant/` (see [assistant.md](assistant.md#checklist-for-a-new-feature)). Preserve integer timeline frames, rational project rates, precise source timing, serialization compatibility, one-step undo, track locks, resource bounds, and existing file protection. Read the quality guideline before choosing a new boundary; update this document when those boundaries change.

Legacy motion transition parameters are shared through `features/library/catalog/motion-transitions.json`. Preview uses `motionTransitions.ts`; native export uses `render/motion_transitions.rs`. Verified original-code transitions bypass these approximations. Catalog sources and current port coverage are documented in `imported-transitions.md` and `effect-code-port.md`.

## Shared playback controls and audio

Library media now creates an isolated `media` preview plan in `features/preview/mediaSource.ts`, using the source dimensions, neutral clip properties, project frame rate, and asset audio metadata. Source frames/play state use the same transport and shortcuts as titles and preset previews, without editing the project or moving its playhead. Compatible-preview replacement swaps only the source path and preserves playback position and pause state. No visible HTML media element supplies browser controls, downloads, playback-rate menus, remote playback, or picture-in-picture.

`Compositor` persists for the lifetime of the player. `mediaElements.ts` creates bounded offscreen decoders, while `audio.ts` owns a single Web Audio context, per-clip gains/fades, monitor volume/mute, and a post-gain level analyser. `useAudioActivation` resumes audio from trusted pointer/keyboard input; project/source switches no longer discard that context. Null/empty preview plans pause or release old media. Monitor volume changes playback only; project/export gain and track mutes retain their existing semantics. Fullscreen includes the editor transport and has its own Escape handling before workspace shortcuts.

The playhead handle lives inside the sticky timeline ruler, above its background; the vertical line remains over clips. `usePlayheadSeek` owns pointer capture, coordinate-to-frame mapping, and cancellation/cleanup on release, Escape, blur, lost capture, project change, and unmount. Scrubbing changes only UI playhead state and does not create undo entries. The isolated `playback` desktop suite measures an actual decoded audio signal through the destination graph and checks mute/volume, source/history isolation, fullscreen, handle dragging/visibility, vertical scrolling, and both supported workspace sizes.

The expanded local-transition catalog is generated from the sanitized `docs/imported-local-inventory.json` by `scripts/import-local-transitions.mjs`. It deduplicates names and aliases against existing identifiers. `scripts/port-source-transitions.mjs` separately imports original source, records hashes and compatibility adaptations, and generates the compiled shader manifest. Of 80 ready programs, one is an internal compositor and 79 are selectable transitions. Seventeen installed entries and six older web-derived entries lack complete original-code adapters and are disabled for new edits. Stored legacy projects remain readable. No installation of the source editor or process is required at runtime.

`features/preview/ported/PortedPass.ts` executes original two-input programs over composed scenes for playback and covers, with bounded textures and a 32-program LRU. Rust `transition_sources.rs` owns availability; edit validation rejects unfinished originals. `render/ported_export.rs` prepares equivalent full-canvas inputs and invokes the embedded C# GPU helper through cancellation-aware `gpu_process.rs`. The helper uses bundled ANGLE for OpenGL ES 3 rendering; an independent desktop OpenGL mode supplies reference frames. Export slices cap transient lossless media use; child decoders and encoders belong to a kill-on-close Windows job. Original audio follows normal export mixing.

`test:desktop -- original-ports` compares all 102 transition records at seven phases against independent original-code reference frames. `original-export` exercises the 100 selectable transition ports through complete preview and native export with patterned media and non-neutral grading. Source hash tests preserve exact originals and runtime libraries. These checks do not claim compatibility with the unfinished closed plugin hosts. Existing local-transition suites filter unavailable originals.

## Rendered library covers and distinct video effects

`features/library/art` renders transition and effect covers through the same picture shader and uniform bindings as playback. Asymmetric A/B scenes expose actual translation, rotation, masks, blur and distortion. Visible cards paint lazily; hover or keyboard focus renders live at up to 30 frames per second, with half-second holds and a two-second transition by default. Imported texture loading pauses the hover clock instead of skipping pictures. Reduced-motion preferences keep a still frame. One shared offscreen WebGL context and a cache limited to 48 still pictures bound thumbnail GPU and bitmap use. Covers no longer use a universal direction arrow or guessed geometric masks.

The earlier Shrapwill Effects collection was curated to 20 choices instead of 73 small variations. The current tab adds verified original programs and removes duplicate menu names, while all ten older style controls remain available for saved projects. Ten Shrapwill algorithms are selected by the core-validated `effectStyle` and `effectAmount` properties: blur, glow, sharpen, outline, emboss, grain, halftone, fisheye, swirl and kaleidoscope. Browser `creativeEffects.ts` and native `render/creative_effects.rs` implement the same normalized equations. Native processing applies these styles before legacy spatial controls, matching browser texture sampling order. Applying a library effect resets all effect settings; color and geometry remain separate. Legacy projects default the new fields to zero and retain their stored older effect settings. Removed catalog variants do not remove or alter effects saved in existing projects.

The `covers` desktop suite checks opposite directions, real animation, reduced motion, distinct effect covers and both desktop sizes. The `effects` suite compares all curated effects against native exports using patterned media, and checks applying, resetting, undo, saving and inspector controls. New source files are included by the existing src/crates/scripts/docs packaging rules.

## Original filter and effect source processing

`effects-manifest.json` records original GLSL, LUT tables, hashes, defaults, texture requirements and compatibility adaptations. The generated public catalog exposes 81 original filters and 121 original effects after alias/name deduplication. `originalFilter` and `originalEffect` are separate core-validated property identifiers with neutral serialization defaults, independent resets and undo support. Older scalar presets remain readable. Known unavailable references remain readable, but cannot be newly selected.

Public filter/effect categories come from the curated functional groups in `features/library/catalog/preset-categories.json`, through `presetCategories.ts`. Every selectable imported preset has one explicit group; source-application categories remain internal provenance. UI cards omit all code/LUT source badges and their tooltips describe the treatment instead of its implementation. Category changes do not alter preset identifiers, settings, rendering, or saved projects.

`SourcePass` prepares original effect/filter textures before ordinary picture rendering and library artwork. `TextureInputs` bounds asynchronous image/LUT loading, preserves alpha and image values, and uses float32 atlases for original LUT data. `render/source_effects.rs` supplies equivalent lossless per-clip native inputs, while `original_resources.rs` owns compiled-in shader/asset/runtime extraction. Audio stays attached to original inputs. `ported_export.rs` accepts these inputs when composing original transitions and sizes interval limits using source dimensions. The generated `texture_assets.rs` lookup accepts only compiled-in asset names. See `imported-filters-effects.md` for resource limits, pending types and validation.

`ported/RenderGraph.ts` and native `ShaderGraph.cs` own bounded multi-stage RGBA rendering. Offline `source-host.mjs` adapters and the `source-script-*.mjs` compiler turn original host scripts into trusted manifest recipes shipped in the repository: the compiler runs a script once with symbolic time, records each pass as a stage and folds per-frame arithmetic into GLSL parameter expressions. Scripts neither handles can be translated by the generic offline translator in `scripts/source-script/` into the same recipe format in the external content pack only (see `docs/imported-filters-effects.md`); clip motions that draw After Effects layout files are compiled there into ordinary stages as well (see `docs/imported-motion-audio-media.md`). Scripts and external plugin hosts are never loaded at runtime. Native resources embed each stage and all referenced textures. `source-random.mjs` precomputes fixed block-noise values to avoid host-dependent floating sine output.

The formerly unfinished transition follow-up adds original alpha-mask kernels, video layer recipes, HDR bloom pyramids, Flash Zoom host curves, perspective-plane geometry and a node-graph blend adapter. Graphs are limited to 32 stages and 256 MiB, with a separate 64 MiB imported-texture cache. Videos retain their original compressed source for export and use hashed lossless frame extracts for browser channel fidelity. `ported/SceneAnalysis.ts` coordinates bounded local face/person frame requests through `services/desktop/analysis.ts` and `commands/render.rs`; core `render/analysis.rs` owns validation, temporary frame cleanup and serialized helper requests. Bundled ONNX CPU inference supplies eye anchors and incoming-person alpha for the original Left Eye Zoom and Zoom Ghost shaders. Proprietary the source editor AI results are not claimed to match these replacement models exactly. No network calls or the source editor installation are used at runtime. Only Flip Up remains disabled because Turn.conf and its original implementation are absent. The unnumbered Warp Zoom ID remains readable as a hidden alias to Warp Zoom 1.

Library tuning defaults to two-second transitions and 60% filter/effect strength. Preview controls retime the two-scene sample or adjust the isolated clip locally, including changes made while a native sample request is pending. Apply and double-click use the current tuning; transitions shortened by clip limits report the actual duration. `filterStrength` and `effectStrength` default to 1 when absent in saved projects, preserving old appearance. Original programs mix their final output with their input; HDR graph intermediates remain unattenuated. Browser color LUTs and picture effects and native LUT/FFmpeg processing use the same independent strength values. The inspector can revise applied strength; undo and serialization retain it.

The incremental filter-library importer supplements the original resource inventory with bundled cinematic cube tables, deduplicating by normalized name and source hash. Filter presentation retains meaningful package categories and falls back to functional groups for uncategorized bundled resources.

### Clip speed and color grading

Speed editing runs in a blocking media worker through the desktop speed service.
It reads only the selected source range and creates a persistent master and browser
preview under the application's `retimed` data directory. Original assets remain
in the project. The Rust Retime edit replaces selected linked source ranges and
updates downstream timing atomically; undo restores the prior source and timing.
Processing checks project revision and session identity before committing. Reverse
processing uses bounded two-second source chunks. Ramps linearly interpolate the
imported source-position/speed points and sample at quarter-second source intervals.
Defaulted Properties.speed records the baseline asset/range, rendered duration and
options. Repeated adjustments re-render that baseline instead of compounding.
The baseline is used only while sourceIn is zero and duration matches the recorded
rendered duration; trimming establishes a new baseline. The Retime edit stores
metadata with linked source changes in one history entry. The inspector commits
at gesture boundaries and serializes work without an Apply button.
Generated masters are application data rather than evictable preview-cache entries.

Color grading is serialized in Properties with neutral defaults for older projects.
The browser and Rust LUT implementations share HSL range weights, exposure/light
adjustments, RGB wheels and piecewise-linear master/channel curves. Existing LUT
rendering carries these grades into preview and export. Delivery remains SDR.
The source-packaging rules include the grading modules, imported preset definitions,
import script, desktop speed service, and tests through their existing directories.

## Auto captions and saved titles

Selecting a text track opens its Titles, Video and Animation defaults. The project stores those settings on the track and copies them into new titles and generated captions. Captions retain their transcript, timing and speaker labels. Choosing a custom title as a track default records its library ID.

The inspector asks whether to apply changed defaults to existing static titles and captions on the selected track. Settings → Timeline stores the preferred response locally. The core's `set_text_default` edit compares the previous and new defaults and applies the changed style fields to eligible clips in the same undo step.

The Titles panel reads a versioned preset and speaker library from local app data.
The inspector saves title formatting, video transforms, compositing, picture keyframes and animation presets with either the current
wording or “Example text”. Custom Titles cards and timeline insertion read that
same stored text. An explicitly inserted custom title carries its saved Video and Animation settings even on a text track. Animation durations are converted to the destination project's frame rate. Older presets load with their saved placement. Caption presets
capture styling. Voice profiles (`speech/library.rs`) hold a model-versioned
speaker embedding, the confirmed samples it averages (at most 20: the enrolment
sample and the latest confirmations; profiles saved with a single embedding load
as one sample) and a default style. Only user confirmations add samples. Native
commands return profile names, styles and sample counts to the interface, never
embeddings. Project files keep applied caption text, timing, speaker labels and
styles, never voice samples.

Speaker identification is optional per generation. `caption_draft` compares each
detected speaker's embedding with the profiles: a clear match (similarity 0.72 with
a 0.08 margin) labels the speaker `voice:<profile id>` with that profile's name and
style; any other speaker gets a generation-scoped ID and "Speaker N". When captions
are applied, the embeddings of unmatched speakers stay in memory for the editor
session (`speech/voices.rs`, at most 500). `caption_voices` lists them with the
likely profile (similarity 0.55 or more) for the "Who is this?" prompts in
`features/captions/SpeakerPrompts.tsx`. `name_caption_voice` applies
`Edit::SetCaptionSpeaker`, which relabels (and, for a saved profile, restyles) one
speaker's captions on one track as a single history entry; its prepare step saves
the sample to the chosen or new profile, so a failed library write leaves history
untouched. Naming a transcript speaker with a new name calls `save_caption_voice`, which
enrols a profile from the speaker's longest caption with that caption's look.
`Library::public` lists each profile whose style differs from the plain caption
style as a `voice` preset, so the Titles library shows it under Voice Profiles
without storing a copy. Text track defaults and voice profiles share
`features/captions/StaticTitleFields.tsx` for their Titles, Video and Animation
settings.
Giving one caption to a saved voice in the transcript calls `teach_caption_voice`
(`speech/teach.rs`), which samples the timeline audio under that caption with the
speaker-analysis worker and adds the longest clean sample of at least 1 s to the
profile. A saved voice is one person: when several detected speakers match the
same profile, `Library::recognise_all` gives it only to the closest.

`Edit::AddCaptions` places captions on a chosen text track, on a new "Captions"
track, or with `by_speaker` on a track for each speaker
(`mutations/caption_tracks.rs`). Each speaker's cues go to the unlocked text track
with their name and take its text default; a missing track is created with the
cue's style as its default. After `SetCaptionSpeaker`, a track that holds only
that speaker's captions and carries their old name follows the new name: it is
renamed, or its captions join the free text track that already has that name.
When `SetTitle` changes a caption's speaker, `follow_caption` moves the clip to
the free text track named after the new speaker and redraws it in that track's
default.
Its `speaker_tracks` map (speaker ID to track ID) overrides the name match; the
interface fills it from `SpeakerTracksPrompt`, which lists the draft's speakers
with a playable sample once transcription finishes.
Its `existing` option settles overlaps with clips already on a destination track:
refuse (the default), replace the captions there, or leave the new cue out.
Before applying a draft, `useCaptionDraft` asks `caption_conflicts` how many cues
would overlap and, if any, shows `CaptionConflictPrompt`; the draft is kept until
the user answers.

Generate captions opens a setup dialog for the audio source, speaker options,
voice profiles and speech-to-text provider. Starting generation returns to the
panel, where progress and cancellation remain available while the editor is in use.
The transcript appears when the timeline contains caption clips.
The Auto Captions panel's transcript (`features/captions/CaptionTranscript.tsx`)
derives its rows from the snapshot (`transcript.ts`), so the timeline stays the
source. Text and per-caption speaker changes use `Edit::SetTitle`, which validates
caption speakers; renaming a speaker uses `Edit::SetCaptionSpeaker`.

The existing media queue renders the selected audio or audible timeline in
bounded windows. Captioning and video export share FFmpeg gain, fades and
ducking filters. Sherpa-ONNX speaker analysis always runs locally. Its speech
ranges time captions, and assign speakers unless the transcription service does:
Deepgram, ElevenLabs, AssemblyAI and Speechmatics are asked to label speakers
(`Client::labels_speakers`), and `transcribe` turns each run of words by one
service speaker into a turn. Those turns replace the local ones for deciding who
spoke (`Speakers::add_labelled_window`). The local voice samples are still used,
each given to the service turn it lies within (`analysis::on_voices`), only to
link a service's speakers from one request to the next and to saved voices.
Speakers a service told apart in one request never share a person while another
is free, and at least that many people are looked for. Its speaker numbers only hold within
one window and often split one person, so `speech/speakers.rs` keeps each
window's speakers apart until the end. The worker writes one voice sample per
turn with at least 1 s of clean speech (0.5 s or more for short samples, which
only vote when clearly closer to one voice). After the last window, samples are
centred on their plain average (removing the shared mix, mic and compression)
and grouped by average-linkage clustering until the closest groups fall below
-0.05 similarity, or to the number of people the user chose. Groups under 6 s
and 3% of the speech join the closest voice. A turn whose own sample is at
least 1 s and clearly closest to one voice takes that voice; any other turn takes
the group most of its window speaker's sampled speech belongs to, and one with no
usable sample stays unassigned.

A window that would end partway through speech ends in the longest pause
(0.3 s or more) of its last 15 s instead (`analysis::cut`), and the next window
starts there. Speech beyond such a pause is left to the neighbouring window, so
no sentence is cut in two and nothing is transcribed twice. Without a pause the
window keeps its full length, and words in the shared overlap go to the window
that holds their midpoint.

Transcription is provider-neutral. `speech/transcribe` turns pieces of window
audio into timed words, either through bundled whisper.cpp (`transcribe/local.rs`)
or one of the cloud clients in `speech/cloud`. whisper.cpp reports two times for
each token: `offsets`, a rough guess from token probabilities that can be most of
a second out, and `t_dtw`, the token's end from aligning the audio to the text.
A word ends at the `t_dtw` of its last spoken token and starts where the word
before it ended, or later when a pause came between them; `offsets` are used only
when `t_dtw` is missing. The cloud
clients are OpenAI, Groq, Deepgram, ElevenLabs Scribe, AssemblyAI, Speechmatics,
and a custom OpenAI-compatible address. OpenAI's GPT transcription models return
text only. For those, audio is always split into speech stretches, and the chosen
local Whisper model (or the built-in one) also transcribes each stretch on the
computer, only for its word times. `speech/align.rs` matches the service's words
to the local words in order (edit-distance alignment that tolerates missed,
extra and misheard words), takes the matched times, and places unmatched words
between their matched neighbours. If the local run fails or nothing matches,
`speech/estimate.rs` times the text by spreading it over the stretch's speech
ranges by word length.

Caption lines are built once for the whole job, after the last window, so they
use the final speakers and are not divided at window joins. `speech/timing.rs`
snaps each window's words to the speech range they overlap and, once speakers
are grouped, gives each word to whoever spoke through most of it.
`speech/phrases.rs` then builds the captions for every provider:

- words are split into sentences at pauses of 0.6 s or more and at sentence
  punctuation
- a sentence goes to whoever said most of it; it changes speaker partway only
  when each speaker holds at least three words or 0.7 s
- a sentence over 42 characters or 6 s is cut into the fewest balanced parts,
  preferring commas and short pauses, and not ending a part on a short word
  such as "a" or "to"
- only whole short sentences less than 0.4 s apart share a caption, so the end
  of one sentence is never joined to the start of the next

`timing.rs` then shows each caption 0.1 s before its first word, keeps it up for
0.2 s after its last and for at least 0.8 s when nothing follows sooner, and ends
each line where the next begins so captions never overlap on a track.

With automatic language detection, the audio for Whisper-based providers is split
at pauses into stretches of speech (`analysis::stretches`, `speech/wav.rs`), so each
stretch gets its own language. One whisper.cpp run handles every stretch.
Services that follow language changes themselves receive the whole window.

`speech/settings.rs` stores the provider, local model and language in
`transcription.json` in app data. `speech/models.rs` downloads the optional
small, medium, large-v3-turbo and large-v3 models from Hugging Face. The
downloads are pinned by size and SHA-256, verified with the updater's
`copy_verified`, and stored in `speech-models`. Download jobs do not occupy media
slots. API keys live in Windows Credential Manager (`speech/secrets.rs`). They
are never written to settings or projects, are never returned to the interface,
and are redacted from service errors. `speech/preferences.rs` exposes these as
commands, and `features/settings/CaptionSettings.tsx` presents them through
`services/desktop/transcription.ts`.
Drafts belong to the current editor session. Generation automatically applies plain white captions, or a recognised voice's style. Applying a draft rechecks the source
audio, prepares title artwork, and commits a single undoable clip insertion.
The title renderer handles caption layout for preview and export. SRT uses the
current text and timeline times from visible caption clips.

`npm run prepare:speech` stages checksum-pinned inference runtimes and models,
including the quantized multilingual Whisper base model, for embedding in the
editor with the Visual C++ redistributables. The app extracts them to a verified
cache on first use. Models and installer scratch files are generated under
`target`. The source archive contains the preparation script, worker source,
and redistribution notices.
Cancellable jobs delete their temporary audio and inference output on exit.

## Local audio adjustments

Clip properties contain a defaulted AudioSettings group, validated and committed by
Rust through the existing undoable properties edit. Version-one projects retain
neutral audio behavior. The focused audio inspector presents channels, balance,
pitch, ten-band EQ, loudness normalization, foreground ducking, denoise, and local
voice effects. Basic, Denoise, Voice Filters, and Voice Characters are independent, keyboard-navigable inspector tabs. AudioBasic, AudioDenoise, and AudioVoices own their respective presentation, with shared compact rows in AudioFields/AudioSlider and feature styles in styles/audio-inspector.css. Switching areas is local UI state and never commits an edit; fade controls display seconds while retaining frame-based project values. Settings live in features/audio; components do not call desktop IPC.

media/audio prepares a full trimmed clip into a lossless, 48 kHz stereo FLAC cache
entry, using bundled FFmpeg and cancellable per-entry locks. The cache identity
includes source modification time, clip trim/duration and the validated DSP chain.
prepare_audio runs through the bounded media-job queue, outside the session lock;
it grants access only to derived files for an existing project clip. Preview uses
ProcessedAudio with a serialized, debounced request queue, ignores stale results,
and releases inactive players. Preparing audio is shown as a status over the picture.
Export uses the same full-clip DSP before interval rendering so pitch, normalization,
and echo history do not restart at segment boundaries. Gain and fades remain
separate timeline envelopes. Foreground ducking lowers other audible, unlinked
clips with adjustable fade duration and start-time offset, shared by browser and export formulas. Defaults retain the previous 80 ms / 250 ms envelope. A defaulted internal attack/release split preserves legacy timing. Duck amount stays in dB in project files and displays as percentage reduction.

Normalization offers a validated -36 to -5 LUFS target (default -16), with -1.5 dBTP before manual gain and mixing. Track normalization runs the `measure_loudness` job (`src-tauri/src/commands/leveling.rs`): `media/loudness.rs` reads EBU R128 momentary loudness every 0.1 s after each clip's own effects (without Auto normalize), the clip's current volume and keyframes are added, and `media/leveling.rs` smooths it into centered 3 s windows. The shared target is the gated median of all clips, clamped to -24..-16 LUFS. Passages more than 2 LU above it come down to that band, passages more than 5 LU below are lifted at most 6 dB, and pauses (and the 1.5 s around them) are never lifted. The result is at most 150 simplified `[seconds, dB]` points per clip. The `level_clips_audio` edit merges them into the clip's volume keyframes (existing keys keep their curves), switches Auto normalize off, and commits once; locked clips, clips without audio and out-of-range changes are rejected. Defaulted noise-tool enable flags bypass DSP while preserving intensity. Wind
removal reduces low-frequency rumble; spectral noise/hiss reduction, harmonic
50/60 Hz hum notches, soft-gated quiet reverb tails, and de-essing are local DSP. The voice catalog in features/audio/presets.json is exercised by the real-media integration test for every filter/character combination. Voice characters use pitch and
modulation, and room/echo filters use delays. These are local effects rather than
voice conversion models. No AI enhancement, stem separation, cloned voices,
accounts, or network audio processing is introduced. Existing src/crates/scripts/docs
packaging includes the new modules and generated-fixture tests automatically.

## Keyframe editing

`features/keyframes/` holds the keyframe interface state shared by the timeline and
inspector: `keyframeStore.ts` (the focused change, the timeline view, saved curves,
the curve for new keys, a pending reverse placement and drag drafts, read through
`useSyncExternalStore`), `segments.ts` (pure edits of one change: curve, flip,
retime, remove), `linked.ts` (changes of different properties over the same span,
whole-clip curves and reversed copies) and `properties.ts` (labels, colours and
display units).
Preferences persist locally in `services/keyframePreferences.ts`. The inspector's
Keyframes tab (`features/inspector/keyframePanel/`) and the timeline rows
(`features/timeline/keyframeLanes/`) are presentational; drags draft through the
workspace draft path and commit one `properties` edit on release, so undo, locked
tracks and saved projects behave as for any other property edit. Outside the
Diamonds view, expanded rows follow the selected clips unless Rows for all clips is enabled.
Keyframe visibility independently filters the markers drawn on clips. Row height is added to the
timeline and box-selection layout, and graphs sample only the visible part of the
clip. Delete removes the focused change (and linked ones) only after a press in the
rows or the tab. `ReversePlacement.tsx` draws the reverse ghost and commits one
`properties` edit on click. Auto start and the curve for new keys are applied in
`writePropertiesAt`, which the inspector and the player's transform handles share.

## Inspector presentation

The shared color picker edits RGB effect parameters and solid title styling. Editable glyph fills also accept a gradient with up to twelve ordered stops or an embedded JPEG texture. The picker downsamples imported images to a square tile. Static title preview and export use the same SVG paint definition in the core renderer. Recent and preset colors stay in local editor preferences.

The Puppet workspace routes configured undo and redo shortcuts through project
history. Pin names are editable independently of the original joint identity.
A pose rig can carry one hand-traced polygon cutout with a neck pivot. The
shared shader composites it with a rigid inverse transform and fills exposed
source pixels from the nearest silhouette edge. The original photo stays intact.

New photo rigs use connected pins. A pin stores its parent and either its own
loop, motion area, or a sorted track of clip-relative position offsets in seconds.
The Puppet playhead seeks the selected clip at project frame boundaries. Auto key
commits one edit on release, interpolates from the rest pose, and holds the last
key. The shared shader blends joint rotations and translations between pin
positions. Both preview and export use the same clip-relative clock. Old
whole-rig presets retain their original rendering until edited.

The photo-only Puppet inspector stores up to 32 source-normalized pins in
an optional clip property. Its expanded workspace enters native full screen and
restores the prior window mode when closed. Its camera zooms around the cursor
and pans the image and guides together. Pointer edits use the displayed image
bounds so zoom and pan remain independent of timeline edits and exports.
A cancellable local worker uses bundled MediaPipe
models on a reduced image when the editor requests suggestions. Accepting
suggestions or finishing a pin drag commits a single properties edit.
Body detection retries cropped portraits with additional framing. A single upright
silhouette on a uniform background can supply two explicitly approximate interior
pins when landmarks are unavailable. Head nod and custom motion store a feathered
ellipse and a displacement per moving part. A nod rotates the head around a
neck pivot in pixel coordinates, then translates it. Its outer seam blends the
resting and posed silhouettes into the surrounding photo. Signed rotation
accommodates either facing direction. Custom translation retains its oval falloff.
The pin editor, timeline compositor and native GPU export share
`features/puppet/warp.frag`. The warp blends signed pin travel within local
radii and runs before clip effects. Export decodes one still per interval and
bounds the puppet intermediate to 2048 pixels on its longer side.

InspectorFields, InspectorSlider and InspectorTabs provide the shared compact
controls for Video, Speed and Color. VideoBasic groups transform, compositing
and crop; defaulted VideoSettings retains independent vertical scale, flips and bypass switches. Transition controls are in Animation and retain their editing command.
useSpeedControls coordinates materialized timing through the desktop speed
service; preset cards draw the actual ramp points. ColorBasic groups presets,
LUT, color, light, adjustments and vignette. ColorCurve edits existing fixed
control points; ColorWheel maps pointer positions to the existing RGB grading
triplets. Graph drags draft locally and commit once on release; cancellation
restores the initial values. Defaulted ColorGrade fields hold section bypass flags,
independent LUT strength, sharpening, vignette shape, six secondary curves and seven
SDR tone wheels. Effective settings are resolved without mutating stored properties
in the render plan and browser draft path. Color LUT generation resolves bypass once
per cube, rather than cloning settings for each of its 4,913 samples. HDR delivery
and masks remain unsupported.

VoicePresetIcon renders a distinct authored SVG path for every local filter and
character, defined in voiceIconPaths. All inspector selection, toggle, graph and
waveform accents follow the selected application theme. Hue swatches and color
wheels retain their semantic spectrum colors. The isolated inspector-ui fixture
and desktop inspector-style suite cover narrow/wide layouts, theme changes,
SVG uniqueness, editing gestures, Undo and locked controls. All new source,
styles and test fixtures are included by existing source-packaging directories.

### Clip-local animation

Titles share the Motion Presets and Keyframe Presets browsers with photos and videos.
Title Presets contains the title-specific In, Out and Loop shelves. The preset list
scrolls within the inspector above a fixed duration footer.

Properties.animation stores catalog identifiers and the shared In, Out and Loop
duration in frames. Combo and Keyframe presets each have an optional frame duration.
When omitted, their timing follows the full clip in both preview and export. The model validates identifiers
against a compiled, fixed catalog, never project-supplied expressions or paths.
The browser evaluates its normalized piecewise-linear transform curves; native
export builds corresponding FFmpeg expressions from the same catalog. Animation
uses a fixed output-size canvas and inverse sampling, so zero scale and offscreen
motion do not allocate oversized frames. Static vertical scale and flips share
preview/export geometry. Animation does not change timeline placement or audio.

Animation inspector cards use `AnimationArt` to sample the same curves on hover
or keyboard focus. Only the active card schedules animation frames; reduced
motion keeps a static sample. `KeyframeArt` supplies SVG direction guides.
Selecting a preset drafts the properties into the timeline player immediately
at its existing playhead, then commits through the normal undoable edit path.
The inspector switches out of library source preview without seeking. Clip
transitions remain in the dedicated transition workflow, outside inspector tabs.

scripts/animation-catalog.mjs produces the portable catalog from the imported
animation-source.json. Compiled host animations and looping effects are omitted;
local left/down variants mirror right/up, and outgoing variants reverse entrance
curves relative to a neutral starting transform. Technical reference details and
remaining gaps are recorded in inspector-reference-audit.md.
