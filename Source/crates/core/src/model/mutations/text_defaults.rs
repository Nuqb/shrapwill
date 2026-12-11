use super::super::*;
use serde::{de::DeserializeOwned, Serialize};
use serde_json::{Map, Value};

pub(super) fn set(
    project: &mut Project,
    id: &str,
    preset: StaticTitle,
    apply_existing: bool,
) -> Result<(), String> {
    let track = project
        .tracks
        .iter_mut()
        .find(|t| t.id == id)
        .ok_or("Track not found.")?;
    if track.locked || !track.is_text_track() {
        return Err("Choose an unlocked text track.".into());
    }
    let mut next = preset.normalized()?;
    if let Some(picture) = &mut next.picture {
        picture.at_rate(project.fps.fps());
    }
    if apply_existing {
        let fallback = StaticTitle::caption_default();
        let previous = track.text_default.as_deref().unwrap_or(&fallback);
        update_titles(&mut track.clips, previous, &next, project.fps.fps())?;
    }
    track.text_default = Some(Box::new(next));
    Ok(())
}

/// Restyles a title that was moved onto a text track to the track's text default,
/// keeping its words and speaker. Layered template designs keep their own look.
pub(super) fn adopt(clip: &mut Clip, preset: &StaticTitle, fps: f64) {
    let Some(title) = clip.title.as_mut().filter(|title| title.template.is_none()) else {
        return;
    };
    *title = Title {
        text: std::mem::take(&mut title.text),
        caption: title.caption.take(),
        image_path: None,
        template: None,
        ..preset.title.clone()
    };
    clip.props.x = preset.x;
    clip.props.y = preset.y;
    clip.props.video.transform_enabled = true;
    if let Some(mut picture) = preset.picture.clone().map(|picture| *picture) {
        picture.at_rate(fps);
        picture.apply(&mut clip.props);
    }
}

fn update_titles(
    clips: &mut [Clip],
    old: &StaticTitle,
    new: &StaticTitle,
    fps: f64,
) -> Result<(), String> {
    let format = changes(&value(&old.title.format)?, &value(&new.title.format)?);
    let picture = changes(&picture_values(old, fps)?, &picture_values(new, fps)?);
    let redraw = format.is_some()
        || old.title.style != new.title.style
        || old.title.color != new.title.color
        || old.title.font_size != new.title.font_size;
    for clip in clips {
        let Some(title) = clip.title.as_mut().filter(|title| title.template.is_none()) else {
            continue;
        };
        if old.title.style != new.title.style {
            title.style.clone_from(&new.title.style);
        }
        if old.title.color != new.title.color {
            title.color.clone_from(&new.title.color);
        }
        if old.title.font_size != new.title.font_size {
            title.font_size = new.title.font_size;
        }
        if let Some(patch) = &format {
            patch_value(&mut title.format, patch)?;
        }
        if redraw {
            title.image_path = None;
        }
        if let Some(patch) = &picture {
            patch_picture(&mut clip.props, patch)?;
        }
    }
    Ok(())
}

fn picture_values(preset: &StaticTitle, fps: f64) -> Result<Value, String> {
    let mut props = Properties {
        x: preset.x,
        y: preset.y,
        ..Properties::default()
    };
    if let Some(mut picture) = preset.picture.clone() {
        picture.at_rate(fps);
        picture.apply(&mut props);
    }
    // Compare individual motion slots and keyframe channels even on the first
    // or last preset, so unrelated per-clip animation survives either change.
    props.animation.get_or_insert_with(Default::default);
    props.keyframes.get_or_insert_with(Default::default);
    value(&props)
}

fn patch_picture(props: &mut Properties, patch: &Value) -> Result<(), String> {
    patch_value(props, patch)?;
    if patch.get("keyframes").is_some() && props.keyframes.as_ref().is_some_and(|k| k.is_empty()) {
        props.keyframes = None;
    }
    if patch.get("animation").is_some()
        && props.animation.as_ref().is_some_and(|a| {
            [
                &a.in_preset,
                &a.out_preset,
                &a.loop_preset,
                &a.combo_preset,
                &a.keyframe,
            ]
            .iter()
            .all(|slot| slot.is_empty())
        })
    {
        props.animation = None;
    }
    Ok(())
}

fn value(data: &impl Serialize) -> Result<Value, String> {
    serde_json::to_value(data).map_err(|e| e.to_string())
}

fn patch_value<T: Serialize + DeserializeOwned>(data: &mut T, patch: &Value) -> Result<(), String> {
    let mut updated = value(data)?;
    agent::merge_patch(&mut updated, patch);
    *data = serde_json::from_value(updated).map_err(|e| e.to_string())?;
    Ok(())
}

/// Build the merge patch once per track edit. A fill is one paint choice:
/// a clip may use a different kind of paint from either track default.
fn changes(old: &Value, new: &Value) -> Option<Value> {
    if old == new {
        return None;
    }
    let (Some(before), Some(after)) = (old.as_object(), new.as_object()) else {
        return Some(new.clone());
    };
    let mut patch = Map::new();
    for key in before.keys().filter(|key| !after.contains_key(*key)) {
        patch.insert(key.clone(), Value::Null);
    }
    for (key, next) in after {
        let change = match before.get(key) {
            Some(prev) if key != "fill" => changes(prev, next),
            prev => (prev != Some(next)).then(|| next.clone()),
        };
        if let Some(change) = change {
            patch.insert(key.clone(), change);
        }
    }
    Some(Value::Object(patch))
}
