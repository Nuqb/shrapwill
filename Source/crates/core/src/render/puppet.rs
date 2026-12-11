use crate::{Clip, PuppetMotion};
use std::{
    fs,
    path::{Path, PathBuf},
};

/// Match the single-input preview pass and bound the intermediate RGBA frames.
pub(super) fn size(w: u32, h: u32) -> (u32, u32) {
    let scale = (2048. / f64::from(w.max(h).max(1))).min(1.);
    (
        (f64::from(w) * scale).round().max(2.) as u32,
        (f64::from(h) * scale).round().max(2.) as u32,
    )
}

pub(super) fn shader(directory: &Path, clip: &Clip) -> Result<PathBuf, String> {
    let rig = clip
        .props
        .puppet
        .as_ref()
        .filter(|r| r.valid() && r.active())
        .ok_or("Invalid puppet rig")?;
    // Only validated numbers enter the shader. Pin names remain project metadata.
    let pins = rig
        .pins
        .iter()
        .map(|p| {
            format!(
                "vec4({:.9},{:.9},{:.9},{:.9})",
                p.x, p.y, p.radius, p.travel
            )
        })
        .collect::<Vec<_>>();
    let (x, y) = match rig.preset {
        PuppetMotion::Sway => (rig.amount, 0.),
        PuppetMotion::Bob => (0., rig.amount),
        PuppetMotion::Local | PuppetMotion::Pose => (0., 0.),
    };
    let count = pins.len();
    let degrees = rig
        .pins
        .iter()
        .map(|p| format!("{:.9}", p.local.as_ref().map_or(0., |m| m.nod_degrees())))
        .collect::<Vec<_>>()
        .join(",");
    let local = rig
        .pins
        .iter()
        .map(|p| match &p.local {
            Some(m) => format!(
                "vec4({:.9},{:.9},{:.9},{:.9})",
                m.radius[0] * if m.nod { -1. } else { 1. },
                m.radius[1],
                m.offset[0],
                m.offset[1]
            ),
            None => "vec4(0.0)".to_owned(),
        })
        .collect::<Vec<_>>()
        .join(",");
    let local_amount = if rig.preset == PuppetMotion::Local
        || (rig.preset == PuppetMotion::Pose && rig.pins.iter().any(|p| p.local.is_some()))
    {
        rig.amount
    } else {
        0.
    };
    let body = include_str!("../../../../src/features/puppet/warp.frag")
        .replace(
            "uniform bool puppetPose;",
            &format!(
                "const bool puppetPose = {};",
                rig.preset == PuppetMotion::Pose
            ),
        )
        .replace(
            "uniform int puppetLink[32];",
            &format!(
                "const int puppetLink[{count}] = int[{count}]({});",
                rig.pins
                    .iter()
                    .enumerate()
                    .map(|(i, p)| p
                        .parent
                        .or_else(|| rig.pins.iter().position(|q| q.parent == Some(i)))
                        .map_or(-1, |n| n as i32)
                        .to_string())
                    .collect::<Vec<_>>()
                    .join(",")
            ),
        )
        .replace("uniform vec2 puppetOffsets[32];", "")
        .replace(
            "vec2 poseOffset(int i, float t) { return puppetOffsets[i]; }",
            &pose_shader(rig),
        )
        .replace(
            "uniform float puppetDegrees[32];",
            &format!("const float puppetDegrees[{count}] = float[{count}]({degrees});"),
        )
        .replace(
            "uniform vec4 puppetLocal[32];",
            &format!("const vec4 puppetLocal[{count}] = vec4[{count}]({local});"),
        )
        .replace(
            "uniform float puppetLocalAmount;",
            &format!("const float puppetLocalAmount = {local_amount:.9};"),
        )
        .replace(
            "uniform vec4 puppetPins[32];",
            &format!(
                "const vec4 puppetPins[{count}] = vec4[{count}]({});",
                pins.join(",")
            ),
        )
        .replace(
            "uniform int puppetCount;",
            &format!("const int puppetCount = {count};"),
        )
        .replace(
            "uniform vec3 puppetMotion;",
            &format!(
                "const vec3 puppetMotion = vec3({x:.9},{y:.9},{:.9});",
                rig.period
            ),
        );
    let body = cutout_shader(body, rig);
    let file = directory.join("internal-puppet.frag");
    fs::write(&file, body).map_err(|e| e.to_string())?;
    fs::write(file.with_extension("frag.json"), r#"{"sceneInputs":1}"#)
        .map_err(|e| e.to_string())?;
    Ok(file)
}

fn cutout_shader(body: String, rig: &crate::PuppetRig) -> String {
    let mask = rig
        .pins
        .iter()
        .enumerate()
        .find_map(|(i, p)| p.cutout.as_ref().map(|c| (i, c)));
    let points = mask.map_or(&[[0., 0.]][..], |(_, c)| c.points.as_slice());
    let vec2 = |[x, y]: [f64; 2]| format!("vec2({x:.9},{y:.9})");
    let mut bounds = [1.0_f64, 1.0_f64, 0.0_f64, 0.0_f64];
    for &[x, y] in points {
        bounds = [
            bounds[0].min(x),
            bounds[1].min(y),
            bounds[2].max(x),
            bounds[3].max(y),
        ];
    }
    let [l, t, r, b] = bounds;
    let n = points.len();
    body.replace(
        "uniform int cutPin;",
        &format!("const int cutPin = {};", mask.map_or(-1, |(i, _)| i as i32)),
    )
    .replace(
        "uniform int cutCount;",
        &format!("const int cutCount = {n};"),
    )
    .replace(
        "uniform vec2 cutOutline[48];",
        &format!(
            "const vec2 cutOutline[{n}] = vec2[{n}]({});",
            points
                .iter()
                .copied()
                .map(vec2)
                .collect::<Vec<_>>()
                .join(",")
        ),
    )
    .replace(
        "uniform vec2 cutPivot;",
        &format!(
            "const vec2 cutPivot = {};",
            vec2(mask.map_or([0., 0.], |(_, c)| c.pivot))
        ),
    )
    .replace(
        "uniform vec4 cutBounds;",
        &format!("const vec4 cutBounds = vec4({l:.9},{t:.9},{r:.9},{b:.9});"),
    )
    // A constant negative array subscript is invalid even in unreachable GLSL.
    .replace("puppetPins[cutPin]", "puppetPins[max(0,cutPin)]")
}

fn pose_shader(rig: &crate::PuppetRig) -> String {
    use std::fmt::Write;
    let mut body = String::from("vec2 poseOffset(int i, float t) {\n");
    for (i, pin) in rig.pins.iter().enumerate() {
        if let Some(cycle) = pin.cycle {
            let axis = match cycle {
                crate::PinCycle::Nod => {
                    if let Some(c) = &pin.cutout {
                        writeln!(body,"if(i=={i}) {{ float a=radians({:.9})*(1.0-cos(6.28318530718*t/{:.9}))*0.5; vec2 v=vec2({:.9},{:.9})*iResolution; return (vec2(cos(a)*v.x-sin(a)*v.y,sin(a)*v.x+cos(a)*v.y)-v)/iResolution; }}",c.angle,rig.period,pin.x-c.pivot[0],pin.y-c.pivot[1]).unwrap();
                    }
                    continue;
                }
                crate::PinCycle::Hold => continue,
                crate::PinCycle::Sway => "vec2(1.0,0.0)",
                crate::PinCycle::Bob => "vec2(0.0,1.0)",
            };
            writeln!(body,"if(i=={i}) return {axis} * (min(iResolution.x,iResolution.y)/iResolution) * {:.9} * sin(6.28318530718*t/{:.9});",0.075*rig.amount*pin.travel,rig.period).unwrap();
        } else if !pin.keys.is_empty() {
            writeln!(body, "if(i=={i}) {{").unwrap();
            let neutral = crate::PinKey {
                time: 0.,
                dx: 0.,
                dy: 0.,
            };
            let keys = &pin.keys;
            if keys[0].time == 0. {
                key_branch(&mut body, keys[0], &keys[1..]);
            } else {
                key_branch(&mut body, neutral, keys);
            }
            body.push_str("}\n");
        }
    }
    body.push_str("return vec2(0.0); }");
    body
}

// A balanced search keeps the number of time comparisons logarithmic per pin.
fn key_branch(body: &mut String, previous: crate::PinKey, keys: &[crate::PinKey]) {
    use std::fmt::Write;
    let Some((&end, before)) = keys.split_last() else {
        writeln!(body, "return vec2({:.9},{:.9});", previous.dx, previous.dy).unwrap();
        return;
    };
    if before.is_empty() {
        writeln!(
            body,
            "return mix(vec2({:.9},{:.9}),vec2({:.9},{:.9}),smoothstep({:.9},{:.9},t));",
            previous.dx, previous.dy, end.dx, end.dy, previous.time, end.time
        )
        .unwrap();
        return;
    }
    let middle = keys.len() / 2;
    writeln!(body, "if(t<{:.9}) {{", keys[middle - 1].time).unwrap();
    key_branch(body, previous, &keys[..middle]);
    body.push_str("} else {\n");
    key_branch(body, keys[middle - 1], &keys[middle..]);
    body.push_str("}\n");
}
