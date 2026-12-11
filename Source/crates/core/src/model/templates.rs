//! Library templates: layered clip layouts with normalized timing and placement,
//! inserted into a project as new tracks in one undoable edit.
use super::*;
use serde::{Deserialize, Serialize};

pub const TEXT_SLOT: &str = "Your text here";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateTransition {
    pub kind: String,
    pub seconds: f64,
}
/// Intro/outro animation presets for a template clip.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateAnimation {
    #[serde(default, rename = "in")]
    pub intro: Option<String>,
    #[serde(default, rename = "out")]
    pub outro: Option<String>,
    pub seconds: f64,
}
/// A speed ramp over `source_seconds` of source, as `[position 0..1, speed]` points.
/// The clip is placed at its source length; retiming renders the ramp afterwards.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateSpeed {
    pub points: Vec<[f64; 2]>,
    pub source_seconds: f64,
}
/// One clip of a template. Times are seconds; `x`/`y` are offsets from the frame
/// center as fractions of its width/height; `crop` is left, right, top, bottom.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateClip {
    pub start: f64,
    pub duration: f64,
    #[serde(default)]
    pub source_in: f64,
    /// Media ID once inserted (the template file uses its own media keys).
    #[serde(default)]
    pub media: Option<String>,
    #[serde(default)]
    pub text: bool,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default = "unit")]
    pub scale: f64,
    #[serde(default)]
    pub rotation: f64,
    #[serde(default)]
    pub crop: [f64; 4],
    #[serde(default)]
    pub effect: Option<String>,
    #[serde(default)]
    pub transition: Option<TemplateTransition>,
    /// Frame-anchored mask; the clip is placed to cover the mask's bounds.
    #[serde(default)]
    pub mask: Option<ClipMask>,
    /// `frame` stretches the clip to fill the whole frame (layout overlays and
    /// dividers); otherwise a masked clip is placed to cover its mask.
    #[serde(default)]
    pub fit: Option<String>,
    #[serde(default)]
    pub animation: Option<TemplateAnimation>,
    #[serde(default)]
    pub speed: Option<TemplateSpeed>,
    /// Original filter applied to the clip.
    #[serde(default)]
    pub filter: Option<String>,
    /// Picture-relative shape mask.
    #[serde(default)]
    pub shape_mask: Option<ShapeMask>,
    /// Original effect applied to everything below (an effect layer clip).
    #[serde(default)]
    pub effect_layer: Option<String>,
    /// Display name for effect layers.
    #[serde(default)]
    pub name: Option<String>,
    /// Keyframes with `x`/`y` as frame fractions from center (converted on insert).
    #[serde(default)]
    pub keyframes: Option<Keyframes>,
    /// Opacity 0..1 when not fully opaque.
    #[serde(default)]
    pub opacity: Option<f64>,
    /// Blend mode ID (`model::blend`).
    #[serde(default)]
    pub blend: Option<String>,
    /// Clip ID to use, so a caller can follow up on this clip (such as retiming it).
    #[serde(default)]
    pub id: Option<String>,
}
fn unit() -> f64 {
    1.
}
/// A template track, listed bottom to top.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateTrack {
    pub kind: String,
    pub clips: Vec<TemplateClip>,
}

pub(super) struct Insertion {
    pub name: String,
    pub start: i64,
    pub assets: Vec<MediaAsset>,
    pub layers: Vec<TemplateTrack>,
}

pub(super) fn insert(p: &mut Project, insertion: Insertion) -> Result<(), String> {
    let Insertion {
        name,
        start,
        assets,
        layers,
    } = insertion;
    let ids = add_assets(p, assets);
    let mut transitions = vec![];
    let mut video = vec![];
    let mut audio = vec![];
    for layer in layers {
        let kind = if layer.kind == "audio" {
            "audio"
        } else {
            "video"
        };
        let mut clips = vec![];
        for item in &layer.clips {
            if let Some(clip) = build_clip(p, &ids, item, start)? {
                if let Some(t) = &item.transition {
                    transitions.push((clip.id.clone(), t.clone()));
                }
                clips.push(clip);
            }
        }
        if clips.is_empty() {
            continue;
        }
        remove_overlaps(&mut clips, &p.fps);
        let track = Track {
            text_default: None,
            id: id(),
            name: String::new(),
            kind: kind.into(),
            locked: false,
            muted: false,
            visible: true,
            clips,
        };
        if kind == "video" {
            video.push(track);
        } else {
            audio.push(track);
        }
    }
    if video.is_empty() && audio.is_empty() {
        return Err("This template has no clips that can be placed.".into());
    }
    name_tracks(&name, &mut video, &mut audio);
    // Template layers are bottom to top; Shrapwill lists the top track first.
    for track in video {
        p.tracks.insert(0, track);
    }
    p.tracks.extend(audio);
    for (clip, transition) in transitions {
        apply_transition(p, &clip, transition);
    }
    Ok(())
}

/// Reuses assets already in the project for the same file; returns template ID → project ID.
fn add_assets(
    p: &mut Project,
    assets: Vec<MediaAsset>,
) -> std::collections::HashMap<String, String> {
    let mut ids = std::collections::HashMap::new();
    for asset in assets {
        if let Some(existing) = p.assets.iter().find(|a| a.path == asset.path) {
            ids.insert(asset.id.clone(), existing.id.clone());
        } else {
            ids.insert(asset.id.clone(), asset.id.clone());
            p.assets.push(asset);
        }
    }
    ids
}

fn build_clip(
    p: &Project,
    ids: &std::collections::HashMap<String, String>,
    item: &TemplateClip,
    start: i64,
) -> Result<Option<Clip>, String> {
    let begin = start + p.fps.frames(item.start.max(0.));
    let length = item
        .speed
        .as_ref()
        .map_or(item.duration, |s| s.source_seconds);
    let mut duration = p.fps.frames(length).max(1);
    if let Some(effect) = &item.effect_layer {
        if !super::mutations::layer_available(effect) {
            return Ok(None);
        }
        let name = item.name.clone().unwrap_or_default();
        let clip = super::mutations::effect_layer_clip(effect.clone(), name, begin, duration);
        return Ok(Some(clip));
    }
    let mut clip = if item.text {
        let mut title = Title::preset("plain".into());
        title.text = TEXT_SLOT.into();
        Clip {
            id: id(),
            media_id: None,
            name: TEXT_SLOT.into(),
            start: begin,
            duration,
            source_in: 0.,
            link: None,
            audio_enabled: false,
            props: Properties::default(),
            title: Some(title),
            transition: None,
        }
    } else {
        let Some(media) = item.media.as_ref().and_then(|m| ids.get(m)) else {
            return Ok(None);
        };
        let asset = p
            .assets
            .iter()
            .find(|a| &a.id == media)
            .ok_or("Template media is missing.")?;
        let source_in = if asset.kind == "image" {
            0.
        } else {
            item.source_in.clamp(0., asset.duration)
        };
        if asset.kind != "image" {
            let available = p.fps.frames(asset.duration - source_in);
            if available < 1 {
                return Ok(None);
            }
            duration = duration.min(available);
        }
        Clip {
            id: id(),
            media_id: Some(media.clone()),
            name: asset.name.clone(),
            start: begin,
            duration,
            source_in,
            link: None,
            audio_enabled: asset.has_audio,
            props: Properties::default(),
            title: None,
            transition: None,
        }
    };
    place(p, &mut clip.props, item);
    fit_layout(p, &mut clip, item);
    animate(p, &mut clip, item);
    if let Some(id) = item
        .id
        .as_ref()
        .filter(|id| !id.is_empty() && p.clip(id).is_none())
    {
        clip.id = id.clone();
    }
    Ok(Some(clip))
}

/// Applies a layout clip's mask and frame fit (split-screen cells and overlays).
fn fit_layout(p: &Project, clip: &mut Clip, item: &TemplateClip) {
    let Some(size) = media_size(p, clip) else {
        return;
    };
    clip.props.mask = item.mask.clone().map(Box::new);
    if item.fit.as_deref() == Some("frame") {
        fill_frame(p, &mut clip.props, size);
    } else if clip.props.mask.is_some() {
        cover_mask(p, &mut clip.props, size);
    }
}

fn media_size(p: &Project, clip: &Clip) -> Option<(f64, f64)> {
    if clip.title.is_some() {
        return Some((f64::from(p.width), f64::from(p.height)));
    }
    let asset = p
        .assets
        .iter()
        .find(|a| Some(&a.id) == clip.media_id.as_ref())?;
    Some((
        f64::from(asset.width.max(1)),
        f64::from(asset.height.max(1)),
    ))
}

/// Uncropped picture size and the scale-1 fit factor inside the project frame.
fn base_fit(p: &Project, props: &mut Properties, (width, height): (f64, f64)) -> (f64, f64, f64) {
    for crop in [
        &mut props.crop_left,
        &mut props.crop_right,
        &mut props.crop_top,
        &mut props.crop_bottom,
    ] {
        *crop = 0.;
    }
    let fit = (f64::from(p.width) / width).min(f64::from(p.height) / height);
    (width, height, fit)
}

/// Centers the picture on its mask and scales it to cover the mask's bounds.
pub(crate) fn cover_mask(p: &Project, props: &mut Properties, size: (f64, f64)) {
    let Some([left, top, right, bottom]) = props.mask.as_ref().and_then(|m| m.bounds()) else {
        return;
    };
    let (w, h) = (f64::from(p.width), f64::from(p.height));
    let (cw, ch, fit) = base_fit(p, props, size);
    props.x = ((left + right) / 2. - 0.5) * w;
    props.y = ((top + bottom) / 2. - 0.5) * h;
    props.scale = ((right - left) * w / (cw * fit))
        .max((bottom - top) * h / (ch * fit))
        .clamp(0.01, 10.);
    props.rotation = 0.;
    props.video.height_scale = 1.;
}

/// Stretches the picture to the whole frame, as layout overlays are drawn.
fn fill_frame(p: &Project, props: &mut Properties, size: (f64, f64)) {
    let (cw, ch, fit) = base_fit(p, props, size);
    props.x = 0.;
    props.y = 0.;
    props.rotation = 0.;
    props.scale = (f64::from(p.width) / (cw * fit)).clamp(0.01, 10.);
    props.video.height_scale = (f64::from(p.height) / (ch * fit * props.scale)).clamp(0.01, 100.);
}

fn place(p: &Project, props: &mut Properties, item: &TemplateClip) {
    props.x = item.x * f64::from(p.width);
    props.y = item.y * f64::from(p.height);
    props.scale = item.scale.clamp(0.01, 20.);
    props.rotation = item.rotation;
    let [left, right, top, bottom] = item.crop.map(|v| v.clamp(0., 0.95));
    if left + right < 0.95 && top + bottom < 0.95 {
        (props.crop_left, props.crop_right) = (left, right);
        (props.crop_top, props.crop_bottom) = (top, bottom);
    }
    if let Some(mask) = item.shape_mask.as_ref().filter(|m| m.valid()) {
        props.shape_mask = Some(Box::new(mask.clone()));
    }
    if let Some(keys) = &item.keyframes {
        let mut keys = keys.clone();
        for key in &mut keys.x {
            key.value *= f64::from(p.width);
        }
        for key in &mut keys.y {
            key.value *= f64::from(p.height);
        }
        for key in &mut keys.scale {
            key.value = key.value.clamp(0.01, 20.);
        }
        if keys.valid() && !keys.is_empty() {
            props.keyframes = Some(Box::new(keys));
        }
    }
    if let Some(opacity) = item.opacity.filter(|o| o.is_finite()) {
        props.opacity = opacity.clamp(0., 1.);
    }
    if let Some(mode) = item.blend.as_deref().filter(|m| super::blend::valid(m)) {
        props.blend_mode = mode.into();
    }
    if let Some(filter) = &item.filter {
        if crate::transition_sources::available_property(filter, "filter") {
            props.original_filter = filter.clone();
            props.filter_strength = 1.;
        }
    }
    if let Some(effect) = &item.effect {
        if crate::transition_sources::available_property(effect, "effect") {
            props.original_effect = effect.clone();
            props.effect_strength = 1.;
        }
    }
}

fn animate(p: &Project, clip: &mut Clip, item: &TemplateClip) {
    let Some(animation) = &item.animation else {
        return;
    };
    let settings = AnimationSettings {
        in_preset: animation.intro.clone().unwrap_or_default(),
        out_preset: animation.outro.clone().unwrap_or_default(),
        frames: p
            .fps
            .frames(animation.seconds)
            .clamp(1, (clip.duration / 2).max(1)),
        ..Default::default()
    };
    if settings.valid() {
        clip.props.animation = Some(Box::new(settings));
    }
}

// Converted timings can round into a shared frame; later clips start after earlier ones.
fn remove_overlaps(clips: &mut Vec<Clip>, fps: &FrameRate) {
    clips.sort_by_key(|c| c.start);
    let mut end = i64::MIN;
    clips.retain_mut(|c| {
        if c.start < end {
            let cut = end - c.start;
            if cut >= c.duration {
                return false;
            }
            c.start = end;
            c.duration -= cut;
            c.source_in += fps.seconds(cut);
            if let Some(mask) = &mut c.props.mask {
                mask.shift(fps.seconds(cut));
            }
        }
        end = c.start + c.duration;
        true
    });
}

fn name_tracks(name: &str, video: &mut [Track], audio: &mut [Track]) {
    let base: String = name.chars().take(40).collect();
    for (tracks, label) in [(video, "Video"), (audio, "Audio")] {
        let count = tracks.len();
        for (index, track) in tracks.iter_mut().enumerate() {
            track.name = if count == 1 {
                format!("{base} {label}")
            } else {
                format!("{base} {label} {}", index + 1)
            };
        }
    }
}

/// Applies a template transition when it is available. Shrapwill transitions overlap
/// the previous clip, so the incoming clip's start extends back by the overlap when
/// its source has room; otherwise the transition is left out and timing is unchanged.
fn apply_transition(p: &mut Project, clip_id: &str, transition: TemplateTransition) {
    if !crate::transition_sources::supported(&transition.kind) {
        return;
    }
    let frames = p.fps.frames(transition.seconds).max(1);
    let Ok((frames, delta)) =
        super::mutations::transition_placement(p, clip_id, &transition.kind, frames)
    else {
        return;
    };
    let shift = p.fps.seconds(-delta);
    let still = p
        .clip(clip_id)
        .and_then(|(_, c)| c.media_id.as_ref())
        .and_then(|m| p.assets.iter().find(|a| &a.id == m))
        .is_none_or(|a| a.kind == "image");
    let Ok(clip) = find_mut(p, clip_id) else {
        return;
    };
    if delta > 0 || (delta < 0 && !still && clip.source_in < shift) {
        return;
    }
    clip.start += delta;
    clip.duration -= delta;
    if !still {
        clip.source_in -= shift;
    }
    clip.transition = Some(Transition {
        kind: transition.kind,
        frames,
    });
}
