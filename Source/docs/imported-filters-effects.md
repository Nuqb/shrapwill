# Original filters and effects

## Shake category

`scripts/import-source-shake.mjs` reads both cached English Shake pages, checks
the resource count against the source editor's pagination total, and writes the category
membership to `src/features/library/catalog/shake-effects.json`. The December
7 snapshot contains 81 effects. Existing bundled and content-pack programs keep
their identifiers. Additional recipes are installed in the active content pack.
Set `SHRAPWILL_SOURCE_INSTALLATION` to the installed version directory when
it is outside the default location. Passing an effect name reruns its content-pack
translation. The desktop effect-order test checks the complete visible list.

## Host script compiler

Many of these effects drive their shaders from a host script (`.effect`): a C-like
program that sets parameters per frame, renders intermediate passes
(`DoEffect`/`SwapFboTexture`) and runs bundled kernels by GUID (`GLEffect`, for
example Bloom, DualKawaseBlur and Beam Eclosion). `source-host.mjs` keeps its
hand-written adapters and plain-script handling; any other script now goes through
the offline compiler in `scripts/source-script-*.mjs`:

- `source-script-parser.mjs` parses the script language into a syntax tree.
- `source-script-compiler.mjs` runs `Prepare`/`Running` once with symbolic time.
  Values are constants or GLSL expressions of `u_global_time`, `u_total_time`,
  `u_frame_rate` and `originalResolution`; constant arithmetic is folded
  (`source-script-values.mjs`, `source-script-builtins.mjs`). Long expressions
  become shared GLSL helper functions.
- `source-script-stages.mjs` records each `DoEffect` as a render stage. Stages
  sized from the output become `scale` stages; fixed sizes such as 548×308 become
  orientation-aware `size` stages. The host's native multi-pass kernels (Bloom
  down/up chains, DualKawaseBlur iterations, Beam Eclosion's two directions) are
  expanded into stages; other kernels run as one stage with their configured
  defaults. Only stages the output depends on are kept (at most 32).
- `source-script-merge.mjs` handles branches that depend on time: both sides run,
  parameter values merge into `?:` expressions, and when the sides render different
  stages both are kept and a selector stage picks the active image per frame. Early
  `return`, `break` and `continue` under such conditions are merged the same way.
- `source-script-host-api.mjs` maps the host functions. OpenCV `cv_resize` and
  `cv_blur` on the frame become a GPU box-filter stage.

The compiler keeps every original shader body unchanged; it only adds `#define`
parameter values (with `#undef` for overrides) and, when needed, the host's
`KeySpline` easing function. A script that keeps per-frame state between frames
sees each frame independently, starting from its declared defaults.

Results: 197 previously script-only programs became selectable (for example
Highlight Glow, Vibration Flash, Edge Glow 01–04, Flash Drop, Horizontal Slide Cut,
Gunshot Shake, Camera Shake, Halation and Halo Blur). All 1,439 programs compile in
WebGL 2, and the 199 programs matching the compiled names passed 1,393
WebGL/production-ANGLE frame comparisons. `frame_rate` is now accepted as a host
parameter, which also enabled programs that only lacked it.

Scripts that remain unavailable record a reason as `scriptBlocker` in
`docs/imported-effects-inventory.json`. The main reasons:

- `missing-kernel`: node-graph effects call kernels (for example Basic Blur, Soften,
  Noise Texture) that are built into the source editor and not shipped as shader files.
- `human-segmentation`, `ai-data`: per-frame person masks or AI results.
- `video-texture`, `texture-sequence`, `time-dependent index`: movie files listed
  as images, or image sequences whose frame is chosen per frame.
- `geometry`, `NewMatrix4x4Param`: custom vertex geometry and 3D matrices.
- `random`, `srand`: host random numbers that change per frame.

`scripts/source-shader-exclusions.json` lists programs whose original GLSL does not
compile in WebGL 2 or ANGLE; the importer marks them `requires-shader-adapter`.
Programs that read audio (`AUDIO_INPUT`) or more than eight inputs are marked
`requires-audio` and `too-many-inputs`.

## November 19 refresh (version 16)

The source editor was updated to 16.0.16.22973 and the 15.6.4 installation folder no longer
holds resources. `source-resources.mjs` now uses `SHRAPWILL_SOURCE_INSTALLATION`
or the newest installed version with `resources/wfx_effect`. Re-importing with
resources downloaded alongside templates added 30 programs: 24 selectable shaders
(for example Glitch Effect 9, Flash Screen, Exposure Jitter and several filters),
retaining every previous identifier. All 1,232 shader programs compile; Shape Mask
Effect 03 failed to compile (`TransTc` overload) and is marked
`requires-shader-adapter`. The 35 programs matching the new names passed 245
WebGL/production-ANGLE frame comparisons. New entries without a meaningful source
category were placed in functional groups. The Video Effects order snapshot now
reflects version 16's category tree. `original-ports-desktop-test.mjs` also looks
for the GPU helper under `CARGO_TARGET_DIR`.

## Expanded download refresh

The November 9 refresh adds 381 selectable filters and 264 selectable effects,
while retaining every prior program identifier and source hash. It follows the source editor's
configured download directory rather than assuming the older AppData location.
Original-code and normalized-name duplicates stay hidden.

All 923 shader candidates received seven-phase WebGL/production-ANGLE comparisons.
Six new effects failed texture-budget or frame-agreement checks and remain
unavailable. Earlier compilation checks also excluded unsupported shader stages,
a video-as-image texture and Swing Up's native compiler failure.
The broad desktop export test still reports a frame mismatch for the previously
imported Ascii Art preset. Its existing identifier and availability are retained;
that full-pipeline discrepancy remains unresolved.
Inventoried resources requiring scripts, multi-pass definitions or proprietary processing
remain pending. This refresh does not claim host parity.

The local importer reads version 15.6.4.20299's bundled resources and downloaded `filter`, `resFilterNew`, and `overlay` folders. It copies only shader/LUT source and required texture assets. The inventory retains display names, categories, relative resource locations and availability reasons; account fields and unrelated metadata are not imported.

## Coverage

The Effects sidebar displays local categories and their cards in natural name order.
`scripts/import-source-effect-order.mjs` reads the source editor's resource database in
read-only mode, imports only category names and matched public effect names, and
preserves cached page/card order. Currently 57 ported effects have cached placement;
65 internal/older programs have no matching cached Video Effects listing and remain
under Other imported effects. Shrapwill presets have their own category.
Empty imported categories remain visible. Multiple category memberships do not
create duplicate cards in All. This is a local cache snapshot, not a claim to match
the source editor's changing online recommendations or uncached pages.

The November 9 follow-up also scans downloaded `videoeffects`, `arstickers`, and
`resMuscle` resources. The local `videoeffects` and `resMuscle` folders are empty.
The downloaded Beautify resource references a missing configuration and stays
unavailable. Bundled Human Glitch and Human Pixelate require human segmentation.
The refreshed import includes Text Progress 1. Display categories now retain
specific source categories, with the existing functional categories as fallback
for resources without a category label. Shader fingerprints and normalized names
continue to suppress duplicate cards; saved identifiers remain retained.

`node scripts/inventory-source-special-effects.mjs` inventories 62 local audio
resources in `docs/imported-audio-inventory.json`: three downloaded presets and 59
bundled parameter descriptions. These are not playable ports. Echo, Lobby and
Old Radio supply preset settings, while the processing implementations reside
in compiled host plugins. The bundled descriptions supply parameter ranges
without DSP source. Implementing and verifying independent audio adapters and
the missing body-processing host remains necessary; the importer deliberately
does not expose those records as working effects or copy preview media as effects.

The manifest bundles original filter/effect programs and LUTs, plus hidden aliases retained for saved identifiers. The public catalog exposes 95 original filters and 121 original effects after deduplication. Twenty-six filters use original `.cube` tables. Exact-name and normalized-name matches replace earlier Shrapwill presets in the menu while their saved numeric properties remain supported.

`scripts/import-source-effects.mjs` generates `effects-manifest.json` and `docs/imported-effects-inventory.json`. Original bytes and SHA-256 hashes are retained. The importer accepts a referenced GLSL file or a uniquely matching named GLSL file bundled alongside an older OpenCL configuration. It checks active code rather than treating commented examples as missing parameters. Unavailable entries are inventoried without creating substitute effects.

## Rendering

`SourcePass` renders the original effect, then original filter, into two reusable RGBA targets before the existing Shrapwill treatments, crop, geometry and scalar color adjustments. It preserves the source orientation and alpha. The same pass renders filter/effect covers. The inspector identifies the applied original program; the existing group resets clear its identifier without clearing the other group.

`TextureInputs` decodes original image resources without compositing them over another color. Image textures use their original samples and edge-clamped linear filtering. Animated sequences select frames from normalized clip/transition progress. LUT tables retain float32 entries in a two-dimensional atlas, with explicit trilinear interpolation and original domain bounds. LUT storage uses nearest sampling and no image row flip; original images use the graphics host's bottom-left convention.

Native `source_effects.rs` decodes a bounded original-media interval, executes the same original programs in the embedded ANGLE helper, then supplies its lossless RGBA result to the existing per-clip export chain. Original source inputs remain present for normal audio mixing. Original effects/filters also feed the two-input transition export path. Float uniforms derive from exact clip-local frame time, not an extra rounded progress multiplication. Both graphics hosts calculate normalized pixel centers explicitly to avoid interpolation-rounding differences in original noise code.

The texture cache has at most 16 pending/complete sets and a 64 MiB uploaded-texture budget. Pending requests are not evicted repeatedly. Shader programs retain the existing 16-program LRU. In the preview, `PortedPass` issues a recipe's compile and link without reading their status (`KHR_parallel_shader_compile`), reports the recipe not ready until `COMPLETION_STATUS_KHR` says every program is linked, and asks for a redraw every 50 ms meanwhile; the clip is drawn without the recipe until then. Large translated programs take several seconds to compile in ANGLE, and reading the status early used to freeze the editor for that long. Without the extension the status is read when the recipe is first drawn, as before. Export uses its own native renderer and is unaffected. Export interval limits account for original source dimensions and effect-bearing tracks as well as output dimensions; at least one frame is processed. Lossless media files are removed after each interval, and helper child processes are contained by the existing kill-on-close job. No source-editor process or installation is required at runtime.

## Independent render stages

Shrapwill's own render graph replaces the host scripting for 37 newly enabled filter/effect presets and Halo Blur/Rotary Zoom. It binds source images and bundled textures, executes ordered stages into RGBA8 framebuffers, preserves half-size or fixed portrait-aware intermediate dimensions, and restores the caller's output target. Both browser playback/covers and the native export helper execute the same compiled-in recipes. No source-editor application, plugin host, script interpreter, installation path, or downloaded resource directory is consulted at runtime.

The graph supports up to eight stages, references only earlier results, and caps total frame storage at 128 MiB. Targets are reused for the same layout and released on layout changes. Original scripts and dependency kernels are saved with hashes alongside each adapter. Simple input/texture-binding scripts are recognized conservatively; unknown script operations stay unfinished. The recreated dual-Kawase host uses the bundled original sampling kernel; closed-host pixel parity has not been established.

## Generic script translator (content pack)

`scripts/source-script/` translates downloaded host scripts (`.effect`, usually base64)
into the same `passes` recipe format at import time. Nothing is interpreted at runtime and
translated programs go only to the external content pack (`manifests/effects.json`,
`transitions.json`, and `motions.json` for clip-motion packs with `motion: in|out|combo`),
never to the repository manifests. The shipped hand-written adapters in
`source-host.mjs` / `source-transition-hosts.mjs` are now name-keyed tables and stay
byte-identical; `host-regression.test.mjs` re-derives every shipped adapter entry from the
original packs and compares it with the manifest.

Pipeline:

- `lexer.mjs`/`parser.mjs`: tokenizer and recursive-descent parser for the script subset
  (functions, declarations, arrays, `if`/`for`/`while`, object macros, `#ifdef` resolved
  to the desktop branch).
- `guid-index.mjs`: read-only index from `GLEffect("GUID")` to local `.conf` definitions
  (installed base filters first, then downloaded packs); the folder list is cached in QA.
- `interpreter.mjs`: symbolic execution. Constant control flow runs directly; branches
  that depend on time run both ways under a path condition and merge into GLSL selects
  (`if` becomes `?:`). Loops with constant bounds unroll; time-dependent loops unroll when
  sampled host times prove termination within 24 iterations.
- `ir.mjs`/`ir-eval.mjs`/`glsl.mjs`: typed expression IR with the host's implicit int/float
  promotion, constant folding, JS evaluation, and emission as
  `#define param_<name> <expr>` over `u_global_time`, `u_total_time`, `u_frame_rate` and
  `originalResolution`. `KeySpline` is emitted inline as the host's six-step Newton cubic.
  Large values use a helper function with shared subexpressions in locals.
- `effect-run.mjs`/`host-api.mjs`: host API. Timing (`GetCurrentTime`, `GetTotalTime`,
  `GetFrameRate`), parameters (`PREFIX`, `SET_PREFIX`, `New*Param`, `Set*Param`), effect
  graphs (`GLEffect`, `Running`, `Base_Running`, `DoEffect`, `SetInputFilterData`,
  `SetInputTextures`, `SetInputRGBData*`, `NewFboTexture`, `SwapFboTexture`,
  `GetFboTextureNum`, `GetDstFboTextureNum`, `FilterData`), texture sequences (`GetVecTex`,
  `GetSize`, `SetVecTex`, `GetSequenceFrameSpecificIndex`, `IntPtr`), image channel
  merges and crops used by video-layer helpers (`GetMat`, `GetMatChannel`, `cv_merge`,
  `cv_copyTo`, `MaskBlend`, `.crop`, `.rows`/`.cols`), and person segmentation
  (`GetHuamnSegmanetGrayResult`) through the existing scene analysis
  (`incoming-person`; `outgoing-person`/`source-person` are recorded in `requires`).
- `channel-order.mjs`: the original desktop host supplies scenes and images as B,G,R,A.
  Stage bodies that swizzle `.bgr`/`.bgra` outside comments and never branch on `GL_ES`
  are wrapped so scene/texture samples are swizzled on read and the final colour on write
  (earlier stage results stay in that order). Shaders with `GL_ES` branches already expect
  R,G,B,A and are left unchanged.
- `native-kernels.mjs`: host-implemented multi-pass kernels (dual Kawase blur with any
  iteration count, bloom, beam eclosion, direction blur), following the existing recreated
  adapters.
- `graph.mjs`/`sizes.mjs`/`sequence-timing.mjs`: lowering to at most 32 stages and
  8 inputs within the 256 MiB budget at 1080p; time-dependent input choices become select
  stages; identical stages are shared; script target sizes are fitted to `scale` or a
  portrait-aware `size`; sequence frame choices are fitted to a fixed `frame`,
  `timing: 'progress'` (optional `span`) or `timing: 'fps'` with `fps`/`loop`; any other
  schedule keeps its exact frame formula as `timing: 'expression'` with a JSON
  `expression` tree evaluated like `ir-eval.mjs` (`u_global_time`, `u_total_time`,
  `u_frame_rate`, `originalResolution`; video indices refer to original frames).

Any other host call leaves the item unavailable with `requires-host-api:<name>` (geometry
such as `FloatPtr`/`SetVertexAttribute`/`lookAt`, OpenCV image processing, text paths,
Lottie, face/pose/depth models, folder file loading). Script shapes outside the subset
are `unsupported-script:<reason>`; missing GUIDs are `requires-effect:<GUID>`. The
importer writes those as visibly unavailable manifest entries with the reason, and every
pack result to `journal/<category>.jsonl`.

Runtime contract additions: entries carry `requires` when they need
`texture-timing:fps`, `texture-timing:progress-span`, `texture-timing:expression`,
`texture-timing:video-frame` or a non-incoming person analysis (`analysis:outgoing-person`,
`analysis:source-person`). `src/features/preview/ported/runtime-features.json` lists the
features both hosts implement; the preview registry (`registry.ts`), the Rust recipe
lookup (`transition_sources::runnable`) and the scripts (`coverage.mjs`) read it, and an
entry that lists anything else stays unavailable ("needs a rendering feature that this
version does not support"). All of the above are implemented:

- Texture timing: `TextureTiming.ts` (preview) and `TextureTiming.cs` (native helper)
  choose the frame among a group's original frames: `frame` (also on videos), `timing: 'fps'` (`floor(time
  - fps + 1e-4)`, wrapped when `loop`, otherwise held), `timing: 'progress'`with`span`, or
`timing: 'expression'`. Video groups map original frames to the even browser-frame subset.
- Expressions: `FrameExpression.ts` and its C# twin evaluate the JSON tree with the
  semantics of `ir-eval.mjs` (lanes, int truncation, broadcasting, `KeySpline`). Only the
  listed node kinds, operators, functions and the four clock names are accepted (at most
  20,000 nodes, depth 400); nothing is compiled or run as code. The clock is
  `progress * duration + 1e-6` s, so both hosts land on the same side of exact frame
  boundaries; an evaluation error (integer division by zero) selects frame 0.
  `scripts/source-script/timing-fixtures.mjs` drives parity tests of both hosts against
  the translator (`frameTiming.test.ts`, `transition-gpu/ports.test.mjs` through the
  helper's `--frame-timing` mode).
- Person masks: `source-person` and `outgoing-person` segment the clip source / outgoing
  scene with the bundled local model (the same path as `incoming-person`); the mask is
  bound in place of each `person-mask` texture group. Clip sources are converted to the
  models' bottom-up rows first. No frame leaves the computer.

Commands:

```
node scripts/source-script/dry-run.mjs [--json <file>] [--refresh-index]
SHRAPWILL_CONTENT_PACK=<pack> node scripts/source-script/import.mjs [--limit N] [--sources <list>]
SHRAPWILL_CONTENT_PACK=<pack> node scripts/source-script/render-test.mjs
SHRAPWILL_CONTENT_PACK=<pack> node scripts/source-script/native-check.mjs [--kinds <a,b,...>]
npm run test:script-translator
```

The import is resumable: packs journalled `imported` or `verified` are skipped; failed
packs are retried. Translated parameters are fixed at their configured defaults.

Dry run over the November 2026 downloads (2,214 scripted pack folders in `filter`,
`resFilterNew`, `backgroundremoval`, `resClipMotion`, `transition`,
`resSoundEffectTransition`): 1,285 translated (effects 673, transitions 518, motions 94);
564 of them need no runtime feature beyond the shipped hosts, the others list `requires`
(`texture-timing:fps` 358, `texture-timing:expression` 304, `analysis:source-person` 188,
`texture-timing:progress-span` 20, `analysis:outgoing-person` 6). Not translated:
`requires-host-api` 374 (geometry `FloatPtr` 163, `cv_resize` 55, `GetFolderPath` 54,
`cv_boundingRect` 19, ...), `requires-parameters` 221 (text, AE JSON, face/pose data),
`unsupported-script` 167, `no-filter-definition` 145, `requires-effect` 7; 15 are already
shipped in the repository. With the runtime features above implemented, all 1,285
translated recipes are runnable by requirements (`dry-run.mjs` reports this as
`runtimeCoverage`).

A stratified 145-pack sample (about 30 per runtime feature, every `outgoing-person` pack,
plus Crystal Ball 2 and Circular Multi-screen) imported into a scratch pack rendered
136/145 in WebGL (compile, non-blank, temporal change at seven phases); the nine failures
are marked `failed-verification` (blank or static overlays, mostly overlay/person-mask
effects). 114 of the 136 passing recipes matched the native helper (`--reference-es`,
128x72, mean RGB difference at most 5 per phase), including every recipe without a video
texture group. The other 22 all use content-pack video groups: lossy WebP playback frames
differ slightly from the decoded originals, and videos longer than 120 frames keep only
every n-th frame for playback, so the preview shows the nearest earlier kept frame while
export shows the exact one. Crystal Ball 2's earlier divergence after the midpoint was the
WebGL harness clamping transition scenes that both production hosts mirror; Circular
Multi-screen rendered blank because it assumes the desktop channel order (see
`channel-order.mjs`). Seven of the 145 sample recipes receive that adaptation.

## Compatibility adaptations

- Host parameter macros use a separate namespace so an original local variable cannot collide with a parameter name.
- Desktop integer precision is retained in GLSL ES.
- Uniform-dependent global initializers run at the shader entry; their expressions and order remain intact.
- Vintage's desktop implicit integer-to-float divisions have explicit GLSL ES casts.
- Original equations, texture data and parameter defaults remain in the checked-in manifest; every original source file retains its recorded hash.

`originalFilter` and `originalEffect` default to empty strings in older projects. Only compiled-in identifiers and families are accepted. New edits reject unavailable originals; existing known references remain readable, renderable and removable. No project can supply a shader path or code.

## Remaining resources

Random Block now bundles a float32 lookup of its original fixed per-block random expression, avoiding GPU sine differences while preserving the animated block logic. Other unavailable records require additional script/plugin adapters, human segmentation, missing host-generated tables or parameters, video-overlay recipes, or unavailable rendering code. OpenCL files that require missing host buffers are not replaced with guessed formulas. The inventory records the reason for each resource.

The transition catalog now exposes 100 original-source/recipe transitions. A follow-up completed 21 formerly unfinished cards, retained the old unnumbered Warp Zoom ID as a hidden compatibility alias, and left only Flip Up unfinished because its referenced original implementation is absent. See [the transition port details](effect-code-port.md) for recovered sources, script/geometry/video adapters, independent local subject analysis and the remaining limitation.

## Checks

- Source and texture SHA-256 checks, plus exact float32 LUT-value preservation checks.
- Standalone desktop OpenGL and production ANGLE reference frames compared with WebGL at seven phases per enabled program. Ordinary programs use a mean RGB limit of 5; original GPU random sampling uses 12. Unfinished mismatches stay unavailable.
- `original-media-export` compares every public original filter/effect through complete playback/native export using generated patterned media, including non-neutral grading and geometry.
- `original-export` covers all public original transitions through complete playback/native export.
- Core tests cover known identifiers, invalid paths, serialization, atomic edits and undo; isolated desktop suites cover previews, covers, controls, save/load, resets, layout and normal editing.

These checks establish source identity and agreement within Shrapwill's rendering hosts. They do not establish parity with unavailable parts of the source editor's closed plugin host.

## Bundled cinematic filter follow-up

The incremental `scripts/import-source-filter-library.mjs` imports 14 previously missing cinematic cube tables from the installed material library. Cool Film is skipped because it already exists. Normalized names and SHA-256 source hashes prevent duplicate imports; existing identifiers and legacy project references are preserved. The main importer runs this follow-up after regeneration. Meaningful downloaded filter categories are retained, while bundled entries without category metadata keep their functional groups. The cinematic tables use the existing shared playback/export LUT renderer. AI Color Enhance remains unavailable because its host script is not yet supported.

## Comparison ordering

`scripts/import-source-filter-order.mjs` reads the English category tree and cached filter pages read-only, saving public category labels and filter names. The editor sorts filters by display name with numeric ordering and keeps the Original reset first.
