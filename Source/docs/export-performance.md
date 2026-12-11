# Export performance

Reviewed November 8, 2026. Shrapwill exports locally from original media through bounded FFmpeg jobs. The optimizations here retain the selected encoder, CRF/bitrate, quality preset, output dimensions, frame rate, audio pipeline, cancellation, and atomic destination replacement.

## What changed

- Neutral picture settings no longer create or apply an identity LUT.
- The video chain omits no-op crop, same-size scale, full-opacity adjustment, and zero rotation. Alpha-dependent operations explicitly retain RGBA.
- Intervals containing only neutral, untransformed, full-frame video with the output aspect ratio composite in the encoder's YUV format. Titles, images, grading, spatial effects, opacity changes, transforms, letterboxing, and transitions keep the RGBA path. This avoids subsampled overlay-position rounding for transformed clips. Overlay continues to respect source alpha.
- A completed incoming reveal no longer evaluates its per-pixel mask in later render intervals. Fade keeps its end-of-clip envelope.
- FFmpeg uses at most four filter threads, eight software-encoder threads, and two decoder threads per input. Filter/encoder limits also use half the available logical processors, with a minimum of one. The two-worker media queue remains unchanged.
- Encoder/input arguments live in `render/encoding.rs`. The export coordinator retains interval boundaries, linked timing, audio fades, immutable source snapshots, source-file protection, cancellation, and temporary-file cleanup.

## Animated transforms and parallel intervals

Reviewed December 10, 2026, after an export of a 4 minute 45 second 1080p60 project with 165 animated captions appeared stuck at 0%.

- Animated, anchored or keyframed pictures were placed with a per-pixel `geq` whose expression contained every animation curve, evaluated four times per pixel. One 1080p caption cost about 2 seconds per frame. With 16-sample motion blur the expression reached 4.8 MB and FFmpeg could not allocate it, so the export would have failed after hours.
- Transforms are now evaluated once per frame: `perspective` maps the canvas corners (a one-pixel transparent border gives the same uncovered-pixel transparency), animated opacity is computed on a single pixel and multiplied in, and fixed motion blur averages one warp per shutter sample with premultiplied alpha. Only keyed shutter settings keep the per-pixel path. `per_frame_transforms_match_the_per_pixel_reference` checks the result against the previous per-pixel formula within 2 of 255 per channel.
- Keyframe tracks or key pairs that never change value, and hold keys, produce constants. Rounded corners whose keyed radius stays zero add no filter; one such track had cost 0.2 seconds per full-frame video frame.
- Several intervals encode at once. A single short interval used about a quarter of a 20-thread processor. Each interval keeps its working files in its own folder until it is encoded.

Measured on the project above (Intel Core i7-12700K, software H.264, Balanced): before the change no progress appeared after 150 seconds. With per-frame transforms the full export took **705 s**; with parallel intervals it took **332–350 s** across two runs, with video identical to the 705 s export. Effect-layer intervals stay capped by the 256 MB intermediate budget.

## Short expressions, small layers and shared commands

Reviewed December 10, 2026, by timing every FFmpeg command of a full export of the same project (4 minutes 45 seconds, 1080p60, 165 captions, NVENC H.264, Balanced). The graphics card averaged 7% busy, so the encoder was not the limit.

- `perspective` parses its expressions again for every frame. Text holding a whole animation reached 74,000 characters per corner and, for blurred pictures, cost more than the warp. `render/expression.rs` now evaluates the same FFmpeg expressions once per frame while the interval is prepared, and `table` writes them back as the few values that interval needs, within 1/256 pixel (the filter's own precision). Constant placements are set up once.
- `render/picture_motion.rs` works out which canvas pixels a moving picture passes through in an interval. `picture_transform::place` warps and composites only that box. For a title, `render/title_bounds.rs` starts from its visible pixels. Masks, transitions in progress and sharpening keep the whole canvas.
- A motion-blurred picture at rest is warped once instead of once per shutter sample, and resting stretches of six frames or more get their own intervals. A picture that is not moved is not warped.
- Untouched MP4 footage that fills the frame is the backdrop itself rather than an overlay on black.
- `render/segments.rs` joins up to eight neighbouring intervals (15 seconds at most, and fewer when their sources are larger than 1080p or many pictures overlap) in one command with `concat`. Starting a process with its decoders and an encoder took 0.3 to 0.5 seconds, and the project has 332 intervals. Intervals with lossless effect renders count double, which bounds the files waiting on disk.
- Sound and picture are joined by separate `concat` filters. Joined together, the filter pads the sound with silence when millisecond-rounded frame times of an effect render make the picture look longer. Each interval holds an exact number of frames, and an exact number of samples counted on the timeline (`audio::samples`).
- Sounds in formats that cannot be read exactly from the middle are written once per clip to FLAC before the intervals are drawn, four at a time (`audio::prepare`). Jumping into an MP3 damages its first 26 ms, AAC in Matroska loses up to 1,024 samples, and Matroska, WebM and AVI round their times. `media::audio::span` reads half a second early and cuts to the right moment. The speed tool reads its sources the same way.
- Effects are prepared by the worker that encodes them, so they no longer hold up other intervals. One command runs per four logical processors, up to five.

Measured with that project on the Intel Core i7-12700K: **309 s before, 98 s after**, about **3.2x faster**. Four commands at once took 108 s, six 102 s and eight 96 s. With the final code the export took 92 s, and FFmpeg and the exporter together peaked at 10.4 GB of memory. All 17,100 frames were compared with the previous export by frame number: none stood out from its neighbours by more than compression noise. `per_frame_transforms_match_the_per_pixel_reference` covers whole-canvas and boxed placement, and `tests/export_cuts.rs` checks every frame across 30 short cuts at 29.97 fps, and that sound playing under cuts and effects stays in place to the sample for WAV, MP3, Matroska and WebM sources.

Drawing still happens on the processor. Compositing on the graphics card is the remaining large step.

## Repeatable benchmark

Run from Source:

```powershell
cargo run --release -p cutline-core --example export_benchmark -- ../QA/export-performance/run-name
```

The example generates its own 20-second 1280x720, 30 fps H.264/AAC test source. It measures three exports through the actual Rust renderer, using High quality, software H.264, CRF 17, and the medium preset. It probes each result for duration and audio and writes `results.json`. It never reads personal recordings. Use a new output directory for each run and avoid competing exports when comparing results.

Measured on this computer, an Intel Core i7-12700K with 20 logical processors, using one before/after run per scenario:

- One 20-second clip: **14.531 s before, 2.771 s after**, about **5.2x faster**.
- Ten consecutive cuts totaling 20 seconds: **18.595 s before, 5.057 s after**, about **3.7x faster**.
- One 20-second graded clip: **14.446 s before, 4.374 s after**, about **3.3x faster**.

All outputs contained 600 frames at 30 fps, 1280x720 video, and audio. FFmpeg's whole-video SSIM against the previous exports was 0.997491, 0.997494, and 0.998877 respectively. Encoder thread scheduling and avoiding a neutral RGB round trip can change compressed bytes; these are quality comparisons, not binary-equality claims.

These are generated 720p measurements on this machine, not a promise for every project. Higher-resolution sources, complex effects, many overlapping layers, hardware encoders, and storage can change export time. Spatial effects still process original source coordinates to preserve appearance rather than silently reducing source resolution or changing sampling quality.

## Regression verification

Run CONTRIBUTING.md's checks and the isolated `effects`, `creative`, `render`, `originals`, and `jobs` desktop suites against the final build. These cover preview/export pictures, transformed/alpha media, rational timing, original-media export, job cancellation, destination preservation, and audio. Standard track, shortcut, magnetic timeline, gesture, editing, title, and preset suites cover surrounding behavior.

The creative render test samples compact fixtures to cover the expanded catalog without producing unnecessarily long test movies. It corrects whole-pixel ruler rounding with actual frame-step shortcuts and allows a newly visible media decoder to publish its first texture before applying the same pixel tolerances. Reference comparisons first match the preview to the delivered H.264 4:2:0 color sampling, so thin color edges are compared in the same format. The numerical error limits are unchanged. It never retries an export to hide a rendering mismatch.

Structural review: React/TypeScript UI with a local Rust/Tauri media engine and file/IPC access; no server, database, or authentication checks apply. The export coordinator is smaller after extracting encoding arguments. Explicit FFmpeg option arrays are deliberately declarative; legacy physical-line warnings on those arrays and exempt test blocks are manually reviewed, without changing the quality inventory.
