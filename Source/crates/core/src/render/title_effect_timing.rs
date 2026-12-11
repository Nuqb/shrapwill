use crate::{pack_motions, Clip};

pub(super) struct TimedEffect {
    pub keyed_strength: bool,
    pub kind: String,
    pub strength: f64,
    pub offset: i64,
    pub duration: i64,
}

/// The shader program of a pack motion (title or clip) chosen in an animation slot.
fn shader(id: &str) -> Option<String> {
    if !id.starts_with("motion:text:") && !id.starts_with("motion:clip:") {
        return None;
    }
    pack_motions()
        .iter()
        .find(|m| m.id == id)?
        .shader_kind
        .clone()
}

pub(super) fn has_shader(clip: &Clip) -> bool {
    clip.props.animation.as_ref().is_some_and(|a| {
        [&a.in_preset, &a.out_preset, &a.loop_preset, &a.combo_preset]
            .iter()
            .any(|id| shader(id).is_some())
    })
}
pub(super) fn boundaries(points: &mut Vec<i64>, clip: &Clip) {
    if let Some(range) = clip.props.effect_range {
        points.extend(
            range
                .into_iter()
                .filter(|f| (1..clip.duration).contains(f))
                .map(|f| clip.start + f),
        );
    }
    let Some(a) = clip.props.animation.as_ref() else {
        return;
    };
    let edge = a.frames.min((clip.duration / 2).max(1));
    if shader(&a.in_preset).is_some() {
        points.push(clip.start + edge);
    }
    if shader(&a.out_preset).is_some() {
        points.push(clip.start + clip.duration - edge);
    }
    if let Some(span) = a.combo_frames.filter(|span| *span < clip.duration) {
        if shader(&a.combo_preset).is_some() {
            points.push(clip.start + span);
        }
    }
    if shader(&a.loop_preset).is_some() {
        let mut f = a.frames;
        while f < clip.duration {
            points.push(clip.start + f);
            f += a.frames;
        }
    }
}
/// A letterbox entrance follows the start of its editable timeline range.
pub(super) fn effect_clock(clip: &Clip, kind: &str, local: i64) -> (i64, i64) {
    if kind == "shrapwill_letterbox" {
        if let Some([start, end]) = clip.props.effect_range {
            return (
                local.saturating_sub(start),
                end.min(clip.duration).saturating_sub(start).max(1),
            );
        }
    }
    (local, clip.duration)
}
pub(super) fn passes(clip: &Clip, local: i64) -> Vec<TimedEffect> {
    let p = &clip.props;
    let mut passes = Vec::new();
    for (kind, strength, keyed_strength) in [
        (
            &p.original_effect,
            if p.effect_active(local) {
                p.effect_strength
            } else {
                0.
            },
            p.effect_active(local) && p.has_effect_keys(),
        ),
        (
            &p.original_filter,
            p.filter_strength * p.grade.lut_strength,
            false,
        ),
    ] {
        if !kind.is_empty() && (strength > 0. || keyed_strength) {
            let (offset, duration) = effect_clock(clip, kind, local);
            passes.push(TimedEffect {
                keyed_strength,
                kind: kind.clone(),
                strength,
                offset,
                duration,
            });
        }
    }
    let Some(a) = p.animation.as_ref() else {
        return passes;
    };
    let edge = a.frames.min((clip.duration / 2).max(1));
    for (id, t, d) in [
        (&a.in_preset, local, edge),
        (&a.loop_preset, local % a.frames, a.frames),
        (&a.out_preset, local - clip.duration + edge, edge),
        (
            &a.combo_preset,
            local,
            a.combo_frames.unwrap_or(clip.duration).min(clip.duration),
        ),
    ] {
        if (0..d).contains(&t) {
            if let Some(kind) = shader(id) {
                passes.push(TimedEffect {
                    keyed_strength: false,
                    kind,
                    strength: 1.,
                    offset: t,
                    duration: d,
                });
            }
        }
    }
    passes
}
