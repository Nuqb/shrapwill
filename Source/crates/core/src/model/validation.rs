use super::*;
use std::collections::HashSet;

pub(super) fn validate(project: &Project) -> Result<(), String> {
    validate_settings(project)?;
    let mut ids = HashSet::new();
    for asset in &project.assets {
        if !ids.insert(asset.id.clone()) || !asset.duration.is_finite() || asset.duration < 0. {
            return Err("Invalid media metadata.".into());
        }
    }
    for track in &project.tracks {
        if !ids.insert(track.id.clone())
            || !["video", "audio", "text"].contains(&track.kind.as_str())
        {
            return Err("Invalid track.".into());
        }
        if let Some(preset) = &track.text_default {
            preset.validate()?;
        }
        for clip in &track.clips {
            if track.kind == "text" && (clip.title.is_none() || clip.media_id.is_some()) {
                return Err("Text tracks accept only text clips.".into());
            }
            validate_clip(project, clip, &mut ids)?;
        }
    }
    Ok(())
}

pub(super) fn validate_settings(project: &Project) -> Result<(), String> {
    if project.version != 1 {
        return Err("This project was created by an unsupported version of Shrapwill.".into());
    }
    if project.width < 64
        || project.height < 64
        || project.width > 7680
        || project.height > 7680
        || !project.width.is_multiple_of(2)
        || !project.height.is_multiple_of(2)
        || project.fps.num == 0
        || project.fps.den == 0
        || !(1.0..=120.0).contains(&project.fps.fps())
    {
        return Err("Invalid project dimensions or frame rate.".into());
    }
    Ok(())
}

fn validate_clip(project: &Project, clip: &Clip, ids: &mut HashSet<String>) -> Result<(), String> {
    if !ids.insert(clip.id.clone())
        || clip.start < 0
        || clip.duration < 1
        || clip.start > i64::MAX - clip.duration
        || !clip.source_in.is_finite()
        || clip.source_in < 0.
    {
        return Err("A clip has invalid timing.".into());
    }
    validate_properties(&clip.props)?;
    if let Some(mask) = &clip.props.mask {
        mask.validate()?;
    }
    if let Some(s) = &clip.props.speed {
        validate_speed(project, s)?;
    }
    if let Some(title) = &clip.title {
        validate_title(title)?;
    }
    if let Some(transition) = &clip.transition {
        validate_transition(transition, clip.duration)?;
    }
    validate_source(project, clip)
}

fn finite_properties(p: &Properties) -> bool {
    [
        p.x,
        p.y,
        p.scale,
        p.rotation,
        p.opacity,
        p.brightness,
        p.contrast,
        p.saturation,
        p.warmth,
        p.tint,
        p.sepia,
        p.invert,
        p.posterize,
        p.mosaic,
        p.rgb_split,
        p.shake,
        p.mirror,
        p.wave,
        p.vignette,
        p.scanlines,
        p.effect_amount,
        p.filter_strength,
        p.effect_strength,
        p.gain_db,
        p.crop_left,
        p.crop_right,
        p.crop_top,
        p.crop_bottom,
    ]
    .iter()
    .all(|value| value.is_finite())
}

pub(super) fn validate_properties(p: &Properties) -> Result<(), String> {
    if !(0.01..=100.).contains(&p.video.height_scale) {
        return Err("Invalid vertical scale.".into());
    }
    if p.animation.as_ref().is_some_and(|a| !a.valid()) {
        return Err("Invalid animation settings.".into());
    }
    if p.puppet.as_ref().is_some_and(|rig| !rig.valid()) {
        return Err("Invalid puppet pins or motion settings.".into());
    }
    if !p.audio.valid() {
        return Err("Invalid audio settings.".into());
    }
    if !p.grade.valid() {
        return Err("Invalid color grading values.".into());
    }
    if !crate::transition_sources::valid_property(&p.original_filter, "filter")
        || !crate::transition_sources::valid_property(&p.original_effect, "effect")
    {
        return Err("Unknown original filter or effect.".into());
    }
    let color_and_audio = (0.01..=10.).contains(&p.scale)
        && p.scale_y
            .is_none_or(|scale| (0.0001..=1000.).contains(&scale))
        && p.anchor_x.abs() <= 100_000.
        && p.anchor_y.abs() <= 100_000.
        && (0.0..=0.5).contains(&p.corner_radius)
        && p.effect_knobs.len() <= 8
        && p.letterbox_curves.as_deref().is_none_or(|curves| {
            [curves.entrance.as_ref(), curves.exit.as_ref()]
                .into_iter()
                .flatten()
                .all(|c| super::keyframes::easing::is_valid(&c.ease, c.curve))
        })
        && p.effect_knobs
            .iter()
            .flatten()
            .all(|v| v.is_finite() && v.abs() <= 1.0e9)
        && p.video.blur_range <= 100
        && p.video.blur_intensity <= 100
        && matches!(
            p.video.blur_direction.as_str(),
            "centered" | "forward" | "backward"
        )
        && p.video
            .shutter_phase
            .is_none_or(|v| (-360.0..=360.).contains(&v))
        && p.video
            .shutter_samples
            .is_none_or(|n| (2..=32).contains(&n))
        && [p.effect_speed, p.effect_power, p.effect_gradual]
            .into_iter()
            .flatten()
            .all(|v| (0.0..=100.).contains(&v))
        && p.effect_mask.as_ref().is_none_or(|m| {
            matches!(m.shape.as_str(), "ellipse" | "rectangle")
                && [m.x, m.y, m.width, m.height]
                    .into_iter()
                    .all(|v| (0.0..=1.).contains(&v))
                && m.width > 0.
                && m.height > 0.
        })
        && (0.0..=1.).contains(&p.video.motion_blur)
        && (0.0..=1.).contains(&p.filter_strength)
        && p.effect_range.is_none_or(|[start, end]| start < end)
        && (0.0..=1.).contains(&p.effect_strength)
        && (0.0..=1.).contains(&p.opacity)
        && super::blend::valid(&p.blend_mode)
        && p.keyframes.as_ref().is_none_or(|k| k.valid())
        && p.shape_mask.as_ref().is_none_or(|m| m.valid())
        && (-1.0..=1.).contains(&p.brightness)
        && (0.0..=2.).contains(&p.contrast)
        && (0.0..=2.).contains(&p.saturation)
        && (-1.0..=1.).contains(&p.warmth)
        && (-1.0..=1.).contains(&p.tint)
        && (0.0..=1.).contains(&p.sepia)
        && (0.0..=1.).contains(&p.invert)
        && (p.posterize == 0. || (2.0..=16.).contains(&p.posterize))
        && (0.0..=0.25).contains(&p.mosaic)
        && (0.0..=0.1).contains(&p.rgb_split)
        && (0.0..=0.1).contains(&p.shake)
        && (p.mirror == 0. || p.mirror == 1.)
        && (0.0..=0.1).contains(&p.wave)
        && (0.0..=1.).contains(&p.vignette)
        && (0.0..=1.).contains(&p.scanlines)
        && p.effect_style <= 10
        && (0.0..=1.).contains(&p.effect_amount)
        && (-60.0..=24.).contains(&p.gain_db);
    let crop = [p.crop_left, p.crop_right, p.crop_top, p.crop_bottom]
        .iter()
        .all(|value| (0.0..1.0).contains(value))
        && p.crop_left + p.crop_right < 1.0
        && p.crop_top + p.crop_bottom < 1.0
        && p.crop_preset.as_deref().is_none_or(|preset| {
            [
                "Free", "Original", "16:9", "4:3", "9:16", "1:1", "3:4", "21:9", "4:5",
            ]
            .contains(&preset)
        });
    if !finite_properties(p) || !color_and_audio || !crop || p.fade_in < 0 || p.fade_out < 0 {
        return Err("Invalid clip properties.".into());
    }
    Ok(())
}

pub(super) fn validate_title(title: &Title) -> Result<(), String> {
    if title.text.chars().count() > 2000
        || !title.font_size.is_finite()
        || !(8.0..=250.0).contains(&title.font_size)
        || !super::title_format::is_hex_color(&title.color)
    {
        return Err("Invalid title.".into());
    }
    title.format.validate()?;
    if let Some(speaker) = &title.caption {
        speaker.validate()?;
    }
    match &title.template {
        Some(template) => validate_template(template).map_err(|e| format!("Invalid title: {e}")),
        None => Ok(()),
    }
}

// Bounds keep a template's per-frame render cost and memory predictable.
pub(crate) const TEMPLATE_MAX_LAYERS: usize = 32;
pub(crate) const TEMPLATE_MAX_RUNS: usize = 16;
pub(crate) const TEMPLATE_MAX_KEYFRAMES: usize = 256;
pub(crate) const TEMPLATE_MAX_TEXT: usize = 2000;
pub(crate) const TEMPLATE_MAX_SLOTS: usize = 16;
pub(crate) const TEMPLATE_MAX_FONTS: usize = 32;
pub(crate) const TEMPLATE_MAX_EFFECTS: usize = 16;
pub(crate) const TEMPLATE_MAX_DURATION: f64 = 600.;

fn finite_in(value: f64, range: std::ops::RangeInclusive<f64>) -> bool {
    value.is_finite() && range.contains(&value)
}
fn hex_color(value: &str) -> bool {
    value.len() == 7 && value.starts_with('#') && value[1..].chars().all(|c| c.is_ascii_hexdigit())
}
fn short_id(value: &str) -> bool {
    !value.is_empty() && value.len() <= 64 && !value.chars().any(char::is_control)
}
pub(crate) fn valid_blob_reference(sha256: &str, ext: &str) -> bool {
    sha256.len() == 64
        && sha256
            .chars()
            .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
        && !ext.is_empty()
        && ext.len() <= 8
        && ext
            .chars()
            .all(|c| c.is_ascii_digit() || c.is_ascii_lowercase())
}

fn validate_template(t: &TitleTemplate) -> Result<(), &'static str> {
    if t.version != TEMPLATE_VERSION {
        return Err("unsupported template version");
    }
    let canvas = &t.canvas;
    if !(16..=7680).contains(&canvas.width)
        || !(16..=7680).contains(&canvas.height)
        || !finite_in(canvas.fps, 1.0..=120.)
        || !finite_in(t.duration, 0.01..=TEMPLATE_MAX_DURATION)
        || t.poster_time
            .is_some_and(|time| !finite_in(time, 0.0..=t.duration))
    {
        return Err("invalid canvas or duration");
    }
    if t.layers.is_empty()
        || t.layers.len() > TEMPLATE_MAX_LAYERS
        || t.slots.len() > TEMPLATE_MAX_SLOTS
        || t.fonts.len() > TEMPLATE_MAX_FONTS
    {
        return Err("too many layers, slots, or fonts");
    }
    validate_slots(t)?;
    if t.fonts.iter().any(|font| {
        !valid_blob_reference(&font.sha256, &font.ext)
            || !short_id(&font.family)
            || font.style.len() > 64
    }) {
        return Err("invalid font reference");
    }
    for layer in &t.layers {
        validate_layer(t, layer)?;
    }
    Ok(())
}

fn validate_slots(t: &TitleTemplate) -> Result<(), &'static str> {
    let mut ids = HashSet::new();
    for slot in &t.slots {
        if !short_id(&slot.id)
            || !ids.insert(slot.id.as_str())
            || slot.label.chars().count() > 80
            || slot.text.chars().count() > TEMPLATE_MAX_TEXT
        {
            return Err("invalid text slot");
        }
    }
    Ok(())
}

fn validate_layer(t: &TitleTemplate, layer: &TemplateLayer) -> Result<(), &'static str> {
    validate_common(t, layer.common())?;
    match layer {
        TemplateLayer::Text(text) => validate_text(t, text),
        TemplateLayer::Media(media) => validate_media(media),
        TemplateLayer::Shape(shape) => validate_shape(shape),
    }
}

fn validate_common(t: &TitleTemplate, c: &LayerCommon) -> Result<(), &'static str> {
    let tr = &c.transform;
    if c.id.len() > 64
        || !finite_in(c.start, 0.0..=t.duration)
        || !finite_in(c.end, c.start..=t.duration)
        || c.end <= c.start
    {
        return Err("invalid layer time range");
    }
    if !finite_in(tr.x, -10.0..=10.)
        || !finite_in(tr.y, -10.0..=10.)
        || !finite_in(tr.scale_x, 0.0..=100.)
        || !finite_in(tr.scale_y, 0.0..=100.)
        || !finite_in(tr.rotation, -36000.0..=36000.)
        || !finite_in(tr.opacity, 0.0..=1.)
    {
        return Err("invalid layer transform");
    }
    for channel in c.keyframes.channels() {
        validate_keyframes(channel, t.duration)?;
    }
    if c.effects.len() > TEMPLATE_MAX_EFFECTS
        || c.effects.iter().any(|effect| {
            !short_id(&effect.kind)
                || effect.params.len() > 64
                || effect
                    .params
                    .iter()
                    .any(|(k, v)| k.len() > 64 || !v.is_finite())
        })
    {
        return Err("invalid layer effects");
    }
    Ok(())
}

fn validate_keyframes(keys: &[Keyframe], duration: f64) -> Result<(), &'static str> {
    if keys.len() > TEMPLATE_MAX_KEYFRAMES
        || keys.iter().any(|k| {
            !finite_in(k.time, 0.0..=duration)
                || !finite_in(k.value, -1e6..=1e6)
                || !finite_in(k.in_slope, -1e9..=1e9)
                || !finite_in(k.out_slope, -1e9..=1e9)
        })
        || keys.windows(2).any(|pair| pair[0].time >= pair[1].time)
    {
        return Err("invalid keyframes");
    }
    Ok(())
}

fn validate_text(t: &TitleTemplate, layer: &TextLayer) -> Result<(), &'static str> {
    let layout = &layer.layout;
    if layer.runs.is_empty()
        || layer.runs.len() > TEMPLATE_MAX_RUNS
        || layer
            .runs
            .iter()
            .map(|r| r.text.chars().count())
            .sum::<usize>()
            > TEMPLATE_MAX_TEXT
        || !finite_in(layout.char_spacing, -500.0..=500.)
        || !finite_in(layout.line_spacing, -500.0..=500.)
        || layer
            .slot
            .as_deref()
            .is_some_and(|id| t.slot_text(id).is_none())
    {
        return Err("invalid text layer");
    }
    for anim in [&layer.in_anim, &layer.out_anim].into_iter().flatten() {
        if !short_id(&anim.id) || !finite_in(anim.duration, 0.0..=TEMPLATE_MAX_DURATION) {
            return Err("invalid text animation");
        }
    }
    if layer.runs.iter().all(valid_run) {
        Ok(())
    } else {
        Err("invalid text run")
    }
}

fn valid_run(run: &TextRun) -> bool {
    short_id(&run.font_family)
        && (1..=1000).contains(&run.font_weight)
        && finite_in(run.font_size, 1.0..=2000.)
        && hex_color(&run.color)
        && finite_in(run.opacity, 0.0..=1.)
        && finite_in(run.fill_opacity, 0.0..=1.)
        && finite_in(run.blur, 0.0..=500.)
        && run.gradient.as_ref().is_none_or(valid_gradient)
        && run.texture.as_ref().is_none_or(|t| {
            valid_blob_reference(&t.image.sha256, &t.image.ext)
                && (1..=16384).contains(&t.width)
                && (1..=16384).contains(&t.height)
        })
        && run.border.as_ref().is_none_or(valid_stroke)
        && run.shadow.as_ref().is_none_or(|s| {
            hex_color(&s.color)
                && finite_in(s.opacity, 0.0..=1.)
                && finite_in(s.blur, 0.0..=500.)
                && finite_in(s.dx, -2000.0..=2000.)
                && finite_in(s.dy, -2000.0..=2000.)
        })
        && run.glow.as_ref().is_none_or(|g| {
            hex_color(&g.color) && finite_in(g.radius, 0.0..=500.) && finite_in(g.opacity, 0.0..=1.)
        })
}

fn valid_gradient(g: &Gradient) -> bool {
    finite_in(g.angle, -3600.0..=3600.)
        && (2..=16).contains(&g.stops.len())
        && g.stops
            .iter()
            .all(|s| hex_color(&s.color) && finite_in(s.offset, 0.0..=1.))
}

fn valid_stroke(stroke: &TextBorder) -> bool {
    hex_color(&stroke.color)
        && finite_in(stroke.width, 0.0..=500.)
        && finite_in(stroke.opacity, 0.0..=1.)
        && finite_in(stroke.blur, 0.0..=500.)
        && stroke.gradient.as_ref().is_none_or(valid_gradient)
}

fn validate_media(layer: &MediaLayer) -> Result<(), &'static str> {
    if !valid_blob_reference(&layer.video.sha256, &layer.video.ext)
        || layer
            .alpha
            .as_ref()
            .is_some_and(|a| !valid_blob_reference(&a.sha256, &a.ext))
        || !(1..=16384).contains(&layer.width)
        || !(1..=16384).contains(&layer.height)
        || !finite_in(layer.source_in, 0.0..=86400.)
        || !finite_in(layer.source_duration, 0.0..=86400.)
    {
        return Err("invalid media layer");
    }
    Ok(())
}

fn validate_shape(layer: &ShapeLayer) -> Result<(), &'static str> {
    if !finite_in(layer.width, 0.0..=20000.)
        || !finite_in(layer.height, 0.0..=20000.)
        || !finite_in(layer.corner_radius, 0.0..=10000.)
        || !hex_color(&layer.fill)
        || !finite_in(layer.fill_opacity, 0.0..=1.)
        || layer.stroke.as_ref().is_some_and(|s| !valid_stroke(s))
    {
        return Err("invalid shape layer");
    }
    Ok(())
}

fn validate_transition(transition: &Transition, duration: i64) -> Result<(), String> {
    if !crate::creative::valid_transition(&transition.kind)
        || transition.frames < 1
        || transition.frames > duration
    {
        return Err("Invalid transition.".into());
    }
    Ok(())
}

fn validate_source(project: &Project, clip: &Clip) -> Result<(), String> {
    let Some(media_id) = &clip.media_id else {
        if clip.props.puppet.is_some() {
            return Err("Puppet pins require a photo.".into());
        }
        return if clip.title.is_some() || clip.is_effect_layer() {
            Ok(())
        } else {
            Err("A clip has no media or title.".into())
        };
    };
    let asset = project
        .assets
        .iter()
        .find(|asset| &asset.id == media_id)
        .ok_or("A clip references missing media metadata.")?;
    if clip.props.puppet.is_some() && asset.kind != "image" {
        return Err("Puppet pins require a photo.".into());
    }
    if asset.kind != "image"
        && clip.source_in + project.fps.seconds(clip.duration)
            > asset.duration + project.fps.seconds(1) + 0.001
    {
        return Err("The edit extends beyond the source media.".into());
    }
    Ok(())
}

fn validate_speed(project: &Project, s: &SpeedSettings) -> Result<(), String> {
    if !s.source_in.is_finite()
        || s.source_in < 0.
        || s.duration < 1
        || s.rendered_duration < 1
        || !project.assets.iter().any(|a| a.id == s.media_id)
        || !s.rate.is_finite()
        || !(0.1..=16.).contains(&s.rate)
        || s.points.len() > 16
        || (!s.points.is_empty()
            && (s.points.len() < 2 || s.points[0][0] != 0. || s.points.last().unwrap()[0] != 1.))
        || s.points.iter().any(|p| {
            !p[0].is_finite()
                || !(0. ..=1.).contains(&p[0])
                || !p[1].is_finite()
                || !(0.1..=16.).contains(&p[1])
        })
        || s.points.windows(2).any(|p| p[0][0] >= p[1][0])
    {
        return Err("Invalid speed baseline.".into());
    }
    Ok(())
}
