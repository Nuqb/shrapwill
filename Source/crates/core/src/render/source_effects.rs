use super::{encoding, gpu_process, original_resources, ported_export::Request};
use crate::{media, transition_sources};
use std::{fs, path::PathBuf};
pub(super) fn applied(clip: &crate::Clip) -> bool {
    clip.props.puppet.as_ref().is_some_and(|p| p.active())
        || super::title_effect_timing::has_shader(clip)
        || (!clip.props.original_effect.is_empty()
            && (clip.props.effect_strength > 0. || clip.props.has_effect_keys()))
        || (!clip.props.original_filter.is_empty()
            && clip.props.filter_strength * clip.props.grade.lut_strength > 0.)
}

pub(super) fn whole_layer(clip: &crate::Clip, start: i64) -> bool {
    let p = &clip.props;
    p.transparent_effect_edges
        && !clip.is_effect_layer()
        && p.effect_active(start - clip.start)
        && (p.effect_strength > 0. || p.has_effect_keys())
        && transition_sources::source(&p.original_effect).is_some()
}

pub(super) fn input_args(args: &mut Vec<String>, sources: &[(usize, PathBuf)]) {
    for (_, file) in sources {
        args.extend(media::strings(&[
            "-threads",
            "2",
            "-i",
            &file.to_string_lossy(),
        ]));
    }
}
fn decode(request: &Request<'_>, index: usize) -> Result<PathBuf, String> {
    let rc = request.active[index];
    let file = request
        .directory
        .join(format!("source-decoded-{index}.mkv"));
    // Read past the slice so frame-rate conversion can select its last source frame.
    // The output frame limit below still ends exactly at the effect boundary.
    let read_end = request.end.saturating_add(request.project.fps.frames(1.));
    let mut args = encoding::input_args(&[rc], request.start, read_end, request.project);
    args.extend(media::strings(&[
        "-map",
        "0:v",
        "-an",
        "-vf",
        &format!(
            "{}setpts=PTS-STARTPTS,fps={}/{},tpad=stop_mode=clone:stop=-1",
            encoding::trim_prefix(rc, request.start, request.project, false),
            request.project.fps.num,
            request.project.fps.den
        ),
        "-frames:v",
        &(request.end - request.start).to_string(),
        "-c:v",
        "ffv1",
        "-level",
        "3",
        "-threads",
        "2",
        "-pix_fmt",
        "bgra",
        &file.to_string_lossy(),
    ]));
    media::capture(request.ffmpeg, &args, request.cancel, 1024)?;
    Ok(file)
}
fn process(
    request: &Request<'_>,
    index: usize,
    input: &std::path::Path,
    pass: &super::title_effect_timing::TimedEffect,
    size: (u32, u32),
    transparent: bool,
) -> Result<PathBuf, String> {
    let kind = &pass.kind;
    let shader = if kind == "internal-puppet" {
        super::puppet::shader(request.directory, &request.active[index].clip)?
    } else {
        let entry = transition_sources::source(kind).ok_or("Unknown original effect")?;
        original_resources::shader_for_layer(request.directory, &entry, pass.strength, transparent)?
    };
    if *kind == request.active[index].clip.props.original_effect {
        configure_effect(&shader, request, &request.active[index].clip)?;
    }
    let output = request.directory.join(format!("source-{index}-{kind}.mkv"));
    let output = if input == output {
        output.with_file_name(format!("source-{index}-{kind}-next.mkv"))
    } else {
        output
    };
    let fps = &request.project.fps;
    let mut args = vec![
        shader.to_string_lossy().into_owned(),
        request.ffmpeg.to_string_lossy().into_owned(),
        input.to_string_lossy().into_owned(),
        input.to_string_lossy().into_owned(),
        output.to_string_lossy().into_owned(),
        size.0.to_string(),
        size.1.to_string(),
        fps.num.to_string(),
        fps.den.to_string(),
        pass.offset.to_string(),
        pass.duration.to_string(),
        (request.end - request.start).to_string(),
    ];
    if pass.keyed_strength {
        append_strengths(request, &request.active[index].clip, &mut args)?;
    }
    if kind == "internal-puppet" {
        args.push("--still".into());
    }
    gpu_process::run(
        &original_resources::runtime(request.directory)?,
        &args,
        request.cancel,
    )?;
    Ok(output)
}
pub(super) fn configure_effect(
    shader: &std::path::Path,
    request: &Request<'_>,
    clip: &crate::Clip,
) -> Result<(), String> {
    let path = shader.with_extension("frag.json");
    let p = &clip.props;
    let path_error = |e: std::io::Error| e.to_string();
    let mut recipe: serde_json::Value =
        serde_json::from_slice(&fs::read(&path).map_err(path_error)?).map_err(|e| e.to_string())?;
    if p.transparent_effect_edges || p.effect_direction != crate::EffectDirection::Original {
        super::effect_motion::configure(shader, &mut recipe)?;
    }
    let channels = [
        ("effectSpeed", p.effect_speed),
        ("effectPower", p.effect_power),
        ("effectGradual", p.effect_gradual),
    ];
    let keyed = channels.iter().any(|(name, _)| {
        p.keyframes
            .as_ref()
            .is_some_and(|k| !k.get(name).is_empty())
    });
    let count = if keyed {
        request.end - request.start
    } else {
        1
    };
    let values: Vec<_> = (0..count)
        .map(|i| {
            let at = request.project.fps.seconds(request.start + i - clip.start);
            channels.map(|(name, base)| {
                p.keyframes
                    .as_ref()
                    .and_then(|k| crate::model::keyframes::value_at(k.get(name), at))
                    .or(base)
                    .map_or(-1., |v| v.clamp(0., 100.))
            })
        })
        .collect();
    recipe["effectKnobs"] = serde_json::json!(p
        .effect_knobs
        .iter()
        .map(|v| v.unwrap_or(-1.0e20))
        .collect::<Vec<_>>());
    recipe["effectFrames"] = serde_json::json!(values);
    recipe["effectLoop"] = serde_json::json!(p.effect_loop);
    if p.original_effect == "shrapwill_letterbox" {
        recipe["letterboxHeights"] = serde_json::json!(super::letterbox::heights(request, clip));
    }
    recipe["effectDirection"] = serde_json::json!(p.effect_direction);
    recipe["effectBlur"] = serde_json::json!(p.effect_blur);
    recipe["effectRgb"] = serde_json::json!(p.effect_rgb);
    recipe["effectMask"] = serde_json::json!(p.effect_mask);
    fs::write(path, recipe.to_string()).map_err(path_error)
}
pub(super) fn append_strengths(
    request: &Request<'_>,
    clip: &crate::Clip,
    args: &mut Vec<String>,
) -> Result<(), String> {
    let Some(keys) = clip
        .props
        .keyframes
        .as_ref()
        .filter(|k| !k.effect_strength.is_empty())
    else {
        return Ok(());
    };
    let path = request.directory.join("effect-strength.f32");
    let mut bytes = Vec::new();
    for frame in request.start..request.end {
        let at = request.project.fps.seconds(frame - clip.start);
        let value = crate::model::keyframes::value_at(&keys.effect_strength, at)
            .unwrap_or(clip.props.effect_strength);
        bytes.extend_from_slice(&(value.clamp(0., 1.) as f32).to_le_bytes());
    }
    fs::write(&path, bytes).map_err(|e| e.to_string())?;
    args.push(path.to_string_lossy().into_owned());
    Ok(())
}
pub(super) fn prepare(request: &Request<'_>) -> Result<Vec<(usize, PathBuf)>, String> {
    let mut result = super::title_template::export::prepare(request)?;
    for (index, rc) in request.active.iter().enumerate() {
        let mut passes =
            super::title_effect_timing::passes(&rc.clip, request.start - rc.clip.start);
        let puppet = rc.clip.props.puppet.as_ref().is_some_and(|p| p.active());
        if rc.kind != "video" || rc.clip.is_effect_layer() || (passes.is_empty() && !puppet) {
            continue;
        }
        let (mut input, mut size) = if puppet {
            let size = super::puppet::size(rc.width, rc.height);
            let pass = super::title_effect_timing::TimedEffect {
                kind: "internal-puppet".into(),
                strength: 1.,
                keyed_strength: false,
                offset: request.start - rc.clip.start,
                duration: rc.clip.duration,
            };
            (
                process(
                    request,
                    index,
                    std::path::Path::new(&rc.source),
                    &pass,
                    size,
                    false,
                )?,
                size,
            )
        } else if let Some(pos) = result.iter().position(|(i, _)| *i == index) {
            (result.swap_remove(pos).1, request.size)
        } else {
            (decode(request, index)?, (rc.width, rc.height))
        };
        let camera = if whole_layer(&rc.clip, request.start) {
            Some(passes.remove(0))
        } else {
            None
        };
        for pass in passes {
            let next = process(request, index, &input, &pass, size, false)?;
            let _ = fs::remove_file(input);
            input = next;
        }
        if let Some(camera) = camera {
            let layer = super::ported_export::isolated_layer(request, index, &input)?;
            let _ = fs::remove_file(input);
            size = request.size;
            input = process(request, index, &layer, &camera, size, true)?;
            let _ = fs::remove_file(layer);
        }
        result.push((index, input));
    }
    Ok(result)
}
