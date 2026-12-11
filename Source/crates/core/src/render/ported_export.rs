use super::{
    clip_mask, color, encoding, gpu_process, original_resources, picture_transform,
    plan::RenderClip, ported, source_effects, video, write_lut,
};
use crate::{
    media::{self, Cancel},
    Project,
};
use std::{
    fs,
    path::{Path, PathBuf},
};

// Four transient RGBA frame streams (two inputs, result, previous stage) share
// an estimated 256 MiB lossless-intermediate budget, with half-second maximum slices.
pub(super) fn add_boundaries(
    points: &mut Vec<i64>,
    clip: &crate::Clip,
    project: &Project,
    settings: &crate::media::ExportSettings,
) {
    super::title_effect_timing::boundaries(points, clip);
    let source_effect = source_effects::applied(clip);
    let transition = clip
        .transition
        .as_ref()
        .filter(|tr| ported::shader(&tr.kind).is_some());
    if !source_effect && transition.is_none() {
        return;
    }
    let per_frame = frame_bytes(clip, project, settings);
    let quantum =
        ((256 * 1024 * 1024 / per_frame).max(1) as i64).min(project.fps.frames(0.5).max(1));
    let stop = clip.start
        + if source_effect {
            clip.duration
        } else {
            transition.unwrap().frames.min(clip.duration)
        };
    let mut frame = clip.start;
    while let Some(next) = frame.checked_add(quantum).filter(|next| *next < stop) {
        points.push(next);
        frame = next;
    }
}

fn frame_bytes(
    clip: &crate::Clip,
    project: &Project,
    settings: &crate::media::ExportSettings,
) -> u64 {
    let source_effect = source_effects::applied(clip);
    let output_pixels = u64::from(settings.width) * u64::from(settings.height);
    let source_pixels = if source_effect {
        clip.media_id
            .as_ref()
            .and_then(|id| project.assets.iter().find(|asset| &asset.id == id))
            .map_or(
                u64::from(project.width) * u64::from(project.height),
                |asset| u64::from(asset.width) * u64::from(asset.height),
            )
    } else {
        output_pixels
    };
    let source_layers = if source_effect {
        project
            .tracks
            .iter()
            .filter(|track| {
                track.kind != "audio"
                    && track.clips.iter().any(|clip| {
                        clip.props.puppet.as_ref().is_some_and(|p| p.active())
                            || !clip.props.original_effect.is_empty()
                            || !clip.props.original_filter.is_empty()
                    })
            })
            .count()
            .max(1) as u64
    } else {
        1
    };
    source_pixels.max(output_pixels) * 16 * source_layers
}

pub(super) struct Request<'a> {
    pub ffmpeg: &'a Path,
    pub project: &'a Project,
    pub active: &'a [&'a RenderClip],
    pub start: i64,
    pub end: i64,
    pub size: (u32, u32),
    pub directory: &'a Path,
    pub cancel: &'a Cancel,
    pub source_inputs: &'a [(usize, PathBuf)],
}
fn clip_filter(
    request: &Request<'_>,
    index: usize,
    count: usize,
) -> Result<picture_transform::Placed, String> {
    let rc = request.active[index];
    let lut = request.directory.join(format!("original-lut-{index}.cube"));
    let lut = if color::is_neutral(&rc.clip.props) {
        None
    } else {
        write_lut(&rc.clip, &lut)?;
        Some(lut.as_path())
    };
    let mask = clip_mask::prepare(&clip_mask::Request {
        clip: rc,
        project: request.project,
        start: request.start,
        end: request.end,
        size: request.size,
        directory: request.directory,
        label: &format!("original-{index}"),
    })?;
    video::layer(&video::VideoInput {
        index,
        source_index: request
            .source_inputs
            .iter()
            .position(|(layer, _)| *layer == index)
            .map(|offset| count + offset),
        clip: rc,
        project: request.project,
        size: request.size,
        start: request.start,
        frames: request.end - request.start,
        lut,
        mask: mask.as_deref(),
    })
}
/// Filters drawing layer `index` over `base` as `output`.
fn overlay(
    request: &Request<'_>,
    index: usize,
    count: usize,
    [base, output]: [&str; 2],
) -> Result<[String; 2], String> {
    let placed = clip_filter(request, index, count)?;
    let position = format!("x={}:y={}", placed.x, placed.y);
    Ok([
        placed.chain,
        format!("[{base}][v{index}]overlay={position}:shortest=1:format=auto[{output}]"),
    ])
}
/// Render just the positioned asset into transparent project space before moving its outline.
pub(super) fn isolated_layer(
    request: &Request<'_>,
    index: usize,
    source: &Path,
) -> Result<PathBuf, String> {
    let mut rc = request.active[index].clone();
    rc.clip.props.transparent_effect_edges = false;
    let active = [&rc];
    let sources = [(0, source.to_path_buf())];
    let local = Request {
        active: &active,
        source_inputs: &sources,
        ..*request
    };
    let (w, h) = request.size;
    let fps = &request.project.fps;
    let duration = fps.seconds(request.end - request.start);
    let [chain, composed] = overlay(&local, 0, 0, ["canvas", "layer"])?;
    let graph = format!("{chain};color=c=black@0:s={w}x{h}:r={}/{}:d={duration},format=rgba[canvas];{composed};[layer]tpad=stop_mode=clone:stop=-1[out]", fps.num, fps.den);
    let script = request
        .directory
        .join(format!("isolated-layer-{index}.txt"));
    fs::write(&script, graph).map_err(|e| e.to_string())?;
    let file = request
        .directory
        .join(format!("isolated-layer-{index}.mkv"));
    let args = media::strings(&[
        "-v",
        "error",
        "-y",
        "-threads",
        "2",
        "-i",
        &source.to_string_lossy(),
        "-filter_complex_threads",
        "2",
        "-filter_complex_script",
        &script.to_string_lossy(),
        "-map",
        "[out]",
        "-an",
        "-frames:v",
        &(request.end - request.start).to_string(),
        "-c:v",
        "ffv1",
        "-threads",
        "2",
        "-pix_fmt",
        "bgra",
        &file.to_string_lossy(),
    ]);
    media::capture(request.ffmpeg, &args, request.cancel, 1024)?;
    Ok(file)
}
fn pair_inputs(
    request: &Request<'_>,
    index: usize,
    previous: &Option<(PathBuf, usize)>,
) -> (Vec<String>, Vec<String>) {
    let (w, h) = request.size;
    let p = request.project;
    let count = index + 1;
    let mut args = encoding::input_args(&request.active[..count], request.start, request.end, p);
    source_effects::input_args(&mut args, request.source_inputs);
    let mut filters = vec![];
    if let Some((file, _)) = previous {
        args.extend(media::strings(&[
            "-threads",
            "2",
            "-i",
            &file.to_string_lossy(),
        ]));
        filters.push(format!(
            "[{}:v]setpts=PTS-STARTPTS,format=rgba[base]",
            count + request.source_inputs.len()
        ));
    } else {
        filters.push(format!(
            "color=c=black:s={w}x{h}:r={}/{}:d={},format=rgba[base]",
            p.fps.num,
            p.fps.den,
            p.fps.seconds(request.end - request.start)
        ));
    }
    (args, filters)
}
fn pair_filters(
    request: &Request<'_>,
    index: usize,
    previous: &Option<(PathBuf, usize)>,
) -> Result<Vec<String>, String> {
    let mut filters = vec![];
    let mut base = "base".to_string();
    for j in 0..index {
        if request.active[j].kind != "video"
            || request.active[j].clip.is_effect_layer()
            || previous.as_ref().is_some_and(|(_, last)| j <= *last)
        {
            continue;
        }
        let next = format!("original-layer-{j}");
        filters.extend(overlay(request, j, index + 1, [&base, &next])?);
        base = next;
    }
    // Hold the last frame so a layer ending a frame early cannot shorten the helper input.
    let hold = format!(
        "tpad=stop_mode=clone:stop_duration={}",
        request.project.fps.seconds(request.end - request.start)
    );
    filters.push(format!("[{base}]{hold},split=2[outgoing][background]"));
    filters.extend(overlay(
        request,
        index,
        index + 1,
        ["background", "incoming-layer"],
    )?);
    filters.push(format!("[incoming-layer]{hold}[incoming]"));
    Ok(filters)
}
fn pair(
    request: &Request<'_>,
    index: usize,
    previous: &Option<(PathBuf, usize)>,
) -> Result<(PathBuf, PathBuf), String> {
    let (mut args, mut filters) = pair_inputs(request, index, previous);
    filters.extend(pair_filters(request, index, previous)?);
    let script = request.directory.join(format!("original-pair-{index}.txt"));
    fs::write(&script, filters.join(";\n")).map_err(|e| e.to_string())?;
    args.extend(media::strings(&[
        "-y",
        "-filter_complex_script",
        &script.to_string_lossy(),
    ]));
    let a = request.directory.join(format!("original-a-{index}.mkv"));
    let b = request.directory.join(format!("original-b-{index}.mkv"));
    for (label, file) in [("[outgoing]", &a), ("[incoming]", &b)] {
        args.extend(media::strings(&[
            "-map",
            label,
            "-an",
            "-c:v",
            "ffv1",
            "-level",
            "3",
            "-threads",
            "2",
            "-pix_fmt",
            "bgra",
            "-frames:v",
            &(request.end - request.start).to_string(),
            &file.to_string_lossy(),
        ]));
    }
    media::capture(request.ffmpeg, &args, request.cancel, 1024)?;
    Ok((a, b))
}
fn render(
    request: &Request<'_>,
    index: usize,
    previous: &Option<(PathBuf, usize)>,
) -> Result<PathBuf, String> {
    let clip = &request.active[index].clip;
    let tr = clip.transition.as_ref().unwrap();
    let original = ported::shader(&tr.kind).unwrap();
    let (a, b) = pair(request, index, previous)?;
    let shader = original_resources::shader(request.directory, &original)?;
    let helper = original_resources::runtime(request.directory)?;
    let output = request
        .directory
        .join(format!("original-result-{index}.mkv"));
    let (w, h) = request.size;
    let fps = &request.project.fps;
    let args = vec![
        shader.to_string_lossy().into_owned(),
        request.ffmpeg.to_string_lossy().into_owned(),
        a.to_string_lossy().into_owned(),
        b.to_string_lossy().into_owned(),
        output.to_string_lossy().into_owned(),
        w.to_string(),
        h.to_string(),
        fps.num.to_string(),
        fps.den.to_string(),
        (request.start - clip.start).to_string(),
        tr.frames.to_string(),
        (request.end - request.start).to_string(),
    ];
    gpu_process::run(&helper, &args, request.cancel)?;
    let _ = fs::remove_file(a);
    let _ = fs::remove_file(b);
    Ok(output)
}
/// Renders the layers below `index` (on top of any earlier composite) to a lossless file.
fn below(
    request: &Request<'_>,
    index: usize,
    previous: &Option<(PathBuf, usize)>,
) -> Result<PathBuf, String> {
    let (mut args, mut filters) = pair_inputs(request, index, previous);
    let mut base = "base".to_string();
    for j in 0..index {
        let rc = request.active[j];
        if rc.kind != "video"
            || rc.clip.is_effect_layer()
            || previous.as_ref().is_some_and(|(_, last)| j <= *last)
        {
            continue;
        }
        let next = format!("effect-below-{j}");
        filters.extend(overlay(request, j, index + 1, [&base, &next])?);
        base = next;
    }
    // Layers converted to the project rate can end a frame early within a slice;
    // the effect helper needs every frame, so the last one is held.
    filters.push(format!(
        "[{base}]tpad=stop_mode=clone:stop_duration={}[below]",
        request.project.fps.seconds(request.end - request.start)
    ));
    let script = request.directory.join(format!("effect-below-{index}.txt"));
    fs::write(
        &script,
        filters.join(
            ";
",
        ),
    )
    .map_err(|e| e.to_string())?;
    let file = request.directory.join(format!("effect-below-{index}.mkv"));
    args.extend(media::strings(&[
        "-y",
        "-filter_complex_script",
        &script.to_string_lossy(),
        "-map",
        "[below]",
        "-an",
        "-c:v",
        "ffv1",
        "-level",
        "3",
        "-threads",
        "2",
        "-pix_fmt",
        "bgra",
        "-frames:v",
        &(request.end - request.start).to_string(),
        &file.to_string_lossy(),
    ]));
    media::capture(request.ffmpeg, &args, request.cancel, 1024)?;
    Ok(file)
}

/// Applies an effect layer's original effect to the composite of everything below it.
fn effect_layer(
    request: &Request<'_>,
    index: usize,
    previous: &Option<(PathBuf, usize)>,
) -> Result<PathBuf, String> {
    let clip = &request.active[index].clip;
    let p = &clip.props;
    let mut input = below(request, index, previous)?;
    // Same order as clips: the effect, then the filter.
    for (step, (kind, strength, is_effect)) in [
        (&p.original_effect, p.effect_strength, true),
        (
            &p.original_filter,
            p.filter_strength * p.grade.lut_strength,
            false,
        ),
    ]
    .into_iter()
    .filter(|(kind, strength, fx)| {
        !kind.is_empty()
            && (!fx || p.effect_active(request.start - clip.start))
            && (*strength > 0. || (*fx && p.has_effect_keys()))
    })
    .enumerate()
    {
        let output = request
            .directory
            .join(format!("effect-layer-{index}-{step}.mkv"));
        apply_original(request, clip, (kind, strength, is_effect), &input, &output)?;
        let _ = fs::remove_file(&input);
        input = output;
    }
    Ok(input)
}

/// Runs one original effect or filter over a full-frame file.
fn apply_original(
    request: &Request<'_>,
    clip: &crate::Clip,
    (kind, strength, is_effect): (&str, f64, bool),
    input: &Path,
    output: &Path,
) -> Result<(), String> {
    let entry = crate::transition_sources::source(kind).ok_or("Unknown original effect")?;
    let shader = original_resources::shader_with_strength(request.directory, &entry, strength)?;
    if is_effect {
        source_effects::configure_effect(&shader, request, clip)?;
    }
    let (offset, duration) =
        super::title_effect_timing::effect_clock(clip, kind, request.start - clip.start);
    let (w, h) = request.size;
    let fps = &request.project.fps;
    let mut args = vec![
        shader.to_string_lossy().into_owned(),
        request.ffmpeg.to_string_lossy().into_owned(),
        input.to_string_lossy().into_owned(),
        input.to_string_lossy().into_owned(),
        output.to_string_lossy().into_owned(),
        w.to_string(),
        h.to_string(),
        fps.num.to_string(),
        fps.den.to_string(),
        offset.to_string(),
        duration.to_string(),
        (request.end - request.start).to_string(),
    ];
    if is_effect {
        source_effects::append_strengths(request, clip, &mut args)?;
    }
    gpu_process::run(
        &original_resources::runtime(request.directory)?,
        &args,
        request.cancel,
    )
}

pub(super) fn prepare(request: &Request<'_>) -> Result<Option<(PathBuf, usize)>, String> {
    let mut previous = None;
    for (index, rc) in request.active.iter().enumerate() {
        if rc.kind == "video" && rc.clip.is_effect_layer() {
            let file = effect_layer(request, index, &previous)?;
            if let Some((old, _)) = &previous {
                let _ = fs::remove_file(old);
            }
            previous = Some((file, index));
            continue;
        }
        let Some(tr) = &rc.clip.transition else {
            continue;
        };
        if rc.kind != "video"
            || request.start >= rc.clip.start + tr.frames
            || ported::shader(&tr.kind).is_none()
        {
            continue;
        }
        let file = render(request, index, &previous)?;
        if let Some((old, _)) = &previous {
            let _ = fs::remove_file(old);
        }
        previous = Some((file, index));
    }
    Ok(previous)
}
