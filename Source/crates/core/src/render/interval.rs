//! One bounded interval of an export: its inputs, effect renders and filter graph.
use super::segments::Export;
use super::*;
use std::{collections::HashMap, path::PathBuf};

/// The inputs and filter graph of one interval.
pub(super) struct Prepared {
    pub inputs: Vec<String>,
    pub graph: String,
}

/// Prepares the interval `window` in its own folder, so its effect renders, masks and
/// colour tables stay intact while other intervals are prepared. Its inputs follow the
/// `first_input` others already on the command line, and its graph ends in the streams
/// `[vout{suffix}]` and `[aout{suffix}]`.
pub(super) fn prepare(
    export: &Export<'_>,
    window: [i64; 2],
    directory: &Path,
    (first_input, suffix): (usize, &str),
    cancel: &Cancel,
) -> Result<Prepared, String> {
    fs::create_dir_all(directory).map_err(|e| e.to_string())?;
    let [start, end] = window;
    let audio_only = export.settings.kind() == media::ExportKind::Audio;
    let active: Vec<_> = export
        .plan
        .clips
        .iter()
        .filter(|rc| rc.clip.start < end && rc.clip.start + rc.clip.duration > start)
        .filter(|rc| rc.audible || !audio_only)
        .collect();
    let interval = Interval {
        active: &active,
        window,
        directory,
        first_input,
        suffix,
    };
    if audio_only {
        Ok(interval.audio(export))
    } else {
        interval.picture(export, cancel)
    }
}

/// How much `window` adds to a shared command: 1 for footage with a caption or two, and
/// more for larger or more numerous pictures, whose decoders all hold frames in memory.
/// Lossless effect renders count double, because their files wait on disk.
pub(super) fn weight(export: &Export<'_>, [start, end]: [i64; 2]) -> usize {
    const FULL_HD: u64 = 1920 * 1080;
    let drawn = export.plan.clips.iter().filter(|rc| {
        rc.kind == "video" && rc.clip.start < end && rc.clip.start + rc.clip.duration > start
    });
    let (mut pictures, mut effects) = (0, false);
    for rc in drawn {
        let pixels = u64::from(rc.width) * u64::from(rc.height);
        pictures += pixels.div_ceil(FULL_HD).max(1) as usize;
        effects |= renders_effects(&rc.clip, start);
    }
    pictures.div_ceil(2).max(1) * if effects { 2 } else { 1 }
}

/// Whether `clip` is rendered to a lossless file before it is drawn at frame `start`.
fn renders_effects(clip: &Clip, start: i64) -> bool {
    clip.is_effect_layer()
        || super::source_effects::applied(clip)
        || super::title_template::has_text_motion(clip)
        || clip.title.as_ref().is_some_and(|t| t.template.is_some())
        || clip
            .transition
            .as_ref()
            .is_some_and(|tr| start < clip.start + tr.frames)
}

/// The clips and working folder of one interval.
struct Interval<'a> {
    active: &'a [&'a RenderClip],
    window: [i64; 2],
    directory: &'a Path,
    first_input: usize,
    suffix: &'a str,
}

type PreparedEffects = (Vec<(usize, PathBuf)>, Option<(PathBuf, usize)>);

impl Interval<'_> {
    /// Inputs and graph for an audio export: only audible clips are read, and no picture
    /// is drawn.
    fn audio(&self, export: &Export<'_>) -> Prepared {
        let p = export.project;
        let [start, end] = self.window;
        let mut inputs = encoding::clip_inputs(self.active, start, end, p);
        let audio_indices = audio::inputs(
            &mut inputs,
            export.audio,
            self.active,
            (p, start, self.first_input + self.active.len()),
        );
        let layers = Layers {
            export,
            source_inputs: &[],
            original: None,
            audio_indices: &audio_indices,
            interval: self,
        };
        Prepared {
            inputs,
            graph: layers.audio_filters().join(";\n"),
        }
    }

    /// Inputs and graph compositing every layer of the interval, with its audio.
    fn picture(&self, export: &Export<'_>, cancel: &Cancel) -> Result<Prepared, String> {
        let p = export.project;
        let [start, end] = self.window;
        super::original_resources::share_extracted(export.directory, self.directory);
        let (source_inputs, original) = self.render_effects(export, cancel)?;
        let mut inputs = encoding::clip_inputs(self.active, start, end, p);
        super::source_effects::input_args(&mut inputs, &source_inputs);
        if let Some((file, _)) = &original {
            inputs.extend(media::strings(&[
                "-threads",
                "2",
                "-i",
                &file.to_string_lossy(),
            ]));
        }
        let video_inputs = self.first_input
            + self.active.len()
            + source_inputs.len()
            + usize::from(original.is_some());
        let audio_indices = audio::inputs(
            &mut inputs,
            export.audio,
            self.active,
            (p, start, video_inputs),
        );
        let graph = Layers {
            export,
            source_inputs: &source_inputs,
            original: original.as_ref().map(|(_, last)| *last),
            audio_indices: &audio_indices,
            interval: self,
        }
        .graph()?;
        Ok(Prepared { inputs, graph })
    }

    /// Renders clip effects and effect layers to lossless inputs: per-clip source inputs and,
    /// when layers are composited ahead, that render with its topmost layer index.
    fn render_effects(
        &self,
        export: &Export<'_>,
        cancel: &Cancel,
    ) -> Result<PreparedEffects, String> {
        let [start, end] = self.window;
        let mut request = super::ported_export::Request {
            ffmpeg: export.ffmpeg,
            project: export.project,
            active: self.active,
            start,
            end,
            size: (export.settings.width, export.settings.height),
            directory: self.directory,
            cancel,
            source_inputs: &[],
        };
        let source_inputs = super::source_effects::prepare(&request)?;
        request.source_inputs = &source_inputs;
        let original = super::ported_export::prepare(&request)?;
        // Later intervals reuse the helper and models this one extracted.
        super::original_resources::share_extracted(self.directory, export.directory);
        Ok((source_inputs, original))
    }
}

/// The filter graph compositing one interval's layers and mixing its audio.
struct Layers<'a> {
    export: &'a Export<'a>,
    interval: &'a Interval<'a>,
    source_inputs: &'a [(usize, PathBuf)],
    /// Topmost layer already composited into the prepared effect render, if any.
    original: Option<usize>,
    audio_indices: &'a HashMap<String, usize>,
}

impl Layers<'_> {
    /// Labels and inputs continue the numbering of the intervals before this one, so
    /// several intervals can share a command.
    fn index(&self, layer: usize) -> usize {
        self.interval.first_input + layer
    }

    fn graph(&self) -> Result<String, String> {
        let p = self.export.project;
        let settings = self.export.settings;
        let [start, end] = self.interval.window;
        let format = compositing_format(self.interval.active, p, settings);
        let suffix = self.interval.suffix;
        let drawn: Vec<usize> = self
            .interval
            .active
            .iter()
            .enumerate()
            .filter(|(i, rc)| {
                let prepared = self.original.is_some_and(|last| *i <= last);
                rc.kind == "video" && !rc.clip.is_effect_layer() && !prepared
            })
            .map(|(i, _)| i)
            .collect();
        let mut base = format!("base{suffix}");
        let (mut filters, covered) = self.backdrop(&drawn, &base, format)?;
        for &i in &drawn[usize::from(covered)..] {
            let next = format!("o{}", self.index(i));
            filters.extend(self.video_layer(i, &base, &next)?);
            base = next;
        }
        // A still keeps full colour; video uses the encoder's subsampled format.
        let output = if settings.kind() == media::ExportKind::Image {
            "rgb24"
        } else {
            "yuv420p"
        };
        filters.push(format!(
            "[{base}]tpad=stop=-1:stop_mode=clone,trim=end_frame={},format={output},setsar=1[vout{suffix}]",
            end - start
        ));
        filters.extend(self.audio_filters());
        Ok(filters.join(";\n"))
    }

    /// What the `drawn` layers are composited onto, as `base`, and whether the first of them
    /// is already part of it: footage that fills the frame needs no black behind it.
    fn backdrop(
        &self,
        drawn: &[usize],
        base: &str,
        format: &str,
    ) -> Result<(Vec<String>, bool), String> {
        if self.original.is_some() {
            let input = self.index(self.interval.active.len() + self.source_inputs.len());
            let filter = format!("[{input}:v]setpts=PTS-STARTPTS,format={format}[{base}]");
            return Ok((vec![filter], false));
        }
        let p = self.export.project;
        let settings = self.export.settings;
        let [start, end] = self.interval.window;
        let opaque = drawn.first().filter(|i| {
            let rendered = self.source_inputs.iter().any(|(layer, _)| layer == *i);
            !rendered && fills_frame(self.interval.active[**i], p, settings, end)
        });
        if let Some(&i) = opaque {
            // Frames already this size pass through; a file that changes size midway must
            // still match the other intervals.
            let footage = format!(
                "[v{}]scale={}:{}:flags=bicubic,format={format}[{base}]",
                self.index(i),
                settings.width,
                settings.height
            );
            return Ok((vec![self.placed(i)?.chain, footage], true));
        }
        let black = format!(
            "color=c=black:s={}x{}:r={}/{}:d={},format={format}[{base}]",
            settings.width,
            settings.height,
            p.fps.num,
            p.fps.den,
            p.fps.seconds(end - start)
        );
        Ok((vec![black], false))
    }

    /// Filters mixing every audible clip of the interval over silence as `aout`.
    fn audio_filters(&self) -> Vec<String> {
        let samples = audio::samples(&self.export.project.fps, self.interval.window);
        let suffix = self.interval.suffix;
        let mut filters = vec![format!(
            "anullsrc=r=48000:cl=stereo,atrim=end_sample={samples}[silence{suffix}]"
        )];
        let mut audio = vec![format!("[silence{suffix}]")];
        for (i, rc) in self.interval.active.iter().enumerate() {
            if rc.audible {
                filters.push(self.audio_layer(i));
                audio.push(format!("[a{}]", self.index(i)));
            }
        }
        filters.push(format!(
            "{}amix=inputs={}:duration=first:normalize=0,alimiter=limit=0.98:latency=1,atrim=end_sample={samples}[aout{suffix}]",
            audio.join(""),
            audio.len()
        ));
        filters
    }

    /// Filters drawing layer `i` on its own, with its position.
    fn placed(&self, i: usize) -> Result<super::picture_transform::Placed, String> {
        let rc = self.interval.active[i];
        let [start, end] = self.interval.window;
        let size = (self.export.settings.width, self.export.settings.height);
        let directory = self.interval.directory;
        let lut = directory.join(format!("lut-{i}.cube"));
        let lut = if color::is_neutral(&rc.clip.props) {
            None
        } else {
            write_lut(&rc.clip, &lut)?;
            Some(lut.as_path())
        };
        let mask = super::clip_mask::prepare(&super::clip_mask::Request {
            clip: rc,
            project: self.export.project,
            start,
            end,
            size,
            directory,
            label: &i.to_string(),
        })?;
        let rendered = self.source_inputs.iter().position(|(layer, _)| *layer == i);
        video::layer(&video::VideoInput {
            index: self.index(i),
            source_index: rendered.map(|at| self.index(self.interval.active.len() + at)),
            clip: rc,
            project: self.export.project,
            size,
            start,
            frames: end - start,
            lut,
            mask: mask.as_deref(),
        })
    }

    /// Filters placing layer `i` over `base` as `next`.
    fn video_layer(&self, i: usize, base: &str, next: &str) -> Result<Vec<String>, String> {
        let p = self.export.project;
        let [start, end] = self.interval.window;
        let placed = self.placed(i)?;
        let mut filters = vec![placed.chain];
        filters.extend(super::blend::layer_filters(&super::blend::Layer {
            mode: &self.interval.active[i].clip.props.blend_mode,
            base,
            layer: &format!("v{}", self.index(i)),
            output: next,
            position: &format!("x={}:y={}", placed.x, placed.y),
            canvas: (self.export.settings.width, self.export.settings.height),
            rate: &format!("{}/{}", p.fps.num, p.fps.den),
            duration: p.fps.seconds(end - start),
        }));
        Ok(filters)
    }

    fn audio_layer(&self, i: usize) -> String {
        let rc = self.interval.active[i];
        let start = self.interval.window[0];
        let source = self.index(i);
        let audio_index = self.audio_indices.get(&rc.clip.id).copied();
        let audio_index = audio_index.unwrap_or(source);
        let trim = if audio_index == source {
            encoding::trim_prefix(rc, start, self.export.project, true)
        } else {
            String::new()
        };
        let chain = audio::chain(
            self.export.plan,
            rc,
            audio::Input {
                audio_index,
                trim,
                start,
                samples: audio::samples(&self.export.project.fps, self.interval.window),
            },
        );
        format!("{chain}[a{source}]")
    }
}

/// Footage shown exactly as it was recorded, filling the frame.
fn untouched(rc: &RenderClip, p: &Project, settings: &ExportSettings) -> bool {
    let cp = &rc.clip.props;
    color::is_neutral(cp)
        && crate::model::blend::is_normal(&cp.blend_mode)
        && spatial::is_neutral(cp)
        && !cp.transform_on_canvas()
        && cp.corner_radius == 0.
        && cp.vertical_scale() == 1.
        && cp.mask.is_none()
        && cp.opacity == 1.
        && cp.rotation == 0.
        && cp.x == 0.
        && cp.y == 0.
        && cp.scale == 1.
        && [cp.crop_left, cp.crop_right, cp.crop_top, cp.crop_bottom]
            .iter()
            .all(|value| *value == 0.)
        && u64::from(rc.width) * u64::from(settings.height)
            == u64::from(rc.height) * u64::from(settings.width)
        && rc.clip.transition.is_none()
        && rc
            .clip
            .media_id
            .as_ref()
            .and_then(|id| p.assets.iter().find(|a| &a.id == id))
            .is_some_and(|a| a.kind == "video" && a.alpha_codec.is_none())
}

/// Untouched footage that cannot be transparent either. Codecs with alpha come in other
/// containers than MP4, and not every one of them is recognised when media is added.
/// A recording's picture can stop a little before its sound, so the last second before
/// `end` reaches the end of the file is not trusted to have frames.
fn fills_frame(rc: &RenderClip, p: &Project, settings: &ExportSettings, end: i64) -> bool {
    let recorded = p.assets.iter().find(|asset| asset.path == rc.source);
    let has_frames =
        recorded.is_some_and(|asset| encoding::source_offset(rc, end, p) + 1. <= asset.duration);
    let mp4 = Path::new(&rc.source)
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("mp4"));
    mp4 && has_frames && untouched(rc, p, settings)
}

// Keep the full RGBA path for titles, images, grading, effects, and alpha transforms.
// Neutral video can composite directly in the encoder's pixel format; overlay still respects source alpha.
fn compositing_format(
    active: &[&RenderClip],
    p: &Project,
    settings: &ExportSettings,
) -> &'static str {
    let mut layers = active.iter().filter(|rc| rc.kind == "video");
    if layers.all(|rc| untouched(rc, p, settings)) {
        "yuv420p"
    } else {
        "rgba"
    }
}
