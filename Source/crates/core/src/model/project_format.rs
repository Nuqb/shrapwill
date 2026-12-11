use super::{validation, Clip, FrameRate, Project};

pub(super) fn apply(
    p: &mut Project,
    width: u32,
    height: u32,
    fps: FrameRate,
) -> Result<(), String> {
    let resized = (p.width, p.height) != (width, height);
    (p.width, p.height) = (width, height);
    let previous = std::mem::replace(&mut p.fps, fps);
    validation::validate_settings(p)?;
    for clip in p.tracks.iter_mut().flat_map(|t| &mut t.clips) {
        convert_clip(clip, &previous, &p.fps)?;
        if resized {
            if let Some(title) = &mut clip.title {
                title.image_path = None;
            }
        }
    }
    Ok(())
}

pub(super) fn convert_frame(frame: i64, from: &FrameRate, to: &FrameRate) -> Result<i64, String> {
    let numerator = i128::from(frame) * i128::from(to.num) * i128::from(from.den);
    let denominator = i128::from(from.num) * i128::from(to.den);
    i64::try_from((numerator + denominator / 2) / denominator)
        .map_err(|_| "Timeline is too long for this frame rate.".into())
}

pub(super) fn convert_clip(
    clip: &mut Clip,
    from: &FrameRate,
    to: &FrameRate,
) -> Result<(), String> {
    if from == to {
        return Ok(());
    }
    let convert = |frame| convert_frame(frame, from, to);
    let end = convert(clip.start + clip.duration)?;
    clip.start = convert(clip.start)?;
    clip.duration = end - clip.start;
    if clip.duration == 0 {
        return Err(format!(
            "Choose a higher frame rate to keep the short clip “{}”.",
            clip.name
        ));
    }
    clip.props.fade_in = convert(clip.props.fade_in)?;
    clip.props.fade_out = convert(clip.props.fade_out)?;
    if let Some(tr) = &mut clip.transition {
        tr.frames = convert(tr.frames)?.clamp(1, clip.duration);
    }
    if let Some(animation) = &mut clip.props.animation {
        animation.frames = convert(animation.frames)?.max(1);
        for span in [&mut animation.combo_frames, &mut animation.keyframe_frames]
            .into_iter()
            .flatten()
        {
            *span = convert(*span)?.max(1);
        }
    }
    if let Some(speed) = &mut clip.props.speed {
        speed.duration = convert(speed.duration)?.max(1);
        speed.rendered_duration = convert(speed.rendered_duration)?.max(1);
    }
    Ok(())
}
