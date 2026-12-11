use super::{ported_export::Request, title_effect_timing::effect_clock};
use crate::{model::keyframes::easing, Clip, EffectDirection, SlideCurve};

fn eased(curve: Option<&SlideCurve>, phase: f64) -> f64 {
    if phase >= 1. - 1e-7 {
        return 1.;
    }
    if phase <= 0. {
        return 0.;
    }
    let (ease, handles) = curve.map_or(("ease", None), |c| (c.ease.as_str(), c.curve));
    easing::progress(ease, handles, phase)
}

/// Sample the same keyframe curves as the inspector once per frame of this export slice.
pub(super) fn heights(request: &Request<'_>, clip: &Clip) -> Vec<f64> {
    let p = &clip.props;
    let knob = |i: usize, default| p.effect_knobs.get(i).copied().flatten().unwrap_or(default);
    let height = knob(0, 12.8).clamp(0., 50.);
    let fps = request.project.fps.fps();
    let duration = |toggle, slot| {
        if knob(toggle, 0.) >= 0.5 {
            knob(slot, 0.5).clamp(0.05, 5.) * fps
        } else {
            0.
        }
    };
    let enter = duration(1, 2);
    let exit = duration(3, 4);
    if enter + exit == 0. {
        return vec![height];
    }
    let (offset, span) = effect_clock(clip, &p.original_effect, request.start - clip.start);
    let span = if p.effect_loop {
        fps.round() as i64
    } else {
        span
    };
    let both = p.effect_direction == EffectDirection::Both;
    let span = if both { span / 2 + span % 2 } else { span }.max(1);
    let last = (span - 1) as f64;
    if last == 0. {
        return vec![if exit > 0. { 0. } else { height }];
    }
    let fit = (last / (enter + exit)).min(1.);
    let curves = p.letterbox_curves.as_deref();
    (0..request.end - request.start)
        .map(|i| {
            let frame = offset.saturating_add(i);
            let frame = if both || p.effect_loop {
                frame % span
            } else {
                frame
            } as f64;
            let amount = if enter > 0. && frame < enter * fit {
                eased(
                    curves.and_then(|c| c.entrance.as_ref()),
                    frame / (enter * fit),
                )
            } else if exit > 0. && frame >= last - exit * fit {
                1. - eased(
                    curves.and_then(|c| c.exit.as_ref()),
                    1. - (last - frame) / (exit * fit),
                )
            } else {
                1.
            };
            height * amount
        })
        .collect()
}
