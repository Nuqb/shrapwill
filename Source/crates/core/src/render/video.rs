use super::{
    picture_motion::Rect,
    picture_transform::{self, Picture, Placed},
    plan::RenderClip,
    spatial, transitions,
};
use crate::{media, Project};
use std::path::Path;

pub(super) struct VideoInput<'a> {
    pub index: usize,
    pub source_index: Option<usize>,
    pub clip: &'a RenderClip,
    pub project: &'a Project,
    pub size: (u32, u32),
    pub start: i64,
    /// Length of the interval in project frames.
    pub frames: i64,
    pub lut: Option<&'a Path>,
    /// Concat script of the interval's mask frames (`clip_mask::prepare`).
    pub mask: Option<&'a Path>,
}

/// Where the picture's center sits relative to the frame center, in output pixels.
fn placement(input: &VideoInput<'_>) -> (f64, f64) {
    let cp = &input.clip.clip.props;
    let scale = f64::from(input.size.1) / f64::from(input.project.height);
    if cp.transform_on_canvas() {
        (0., 0.)
    } else {
        (cp.x * scale, cp.y * scale)
    }
}

/// Where a layer that no canvas transform placed goes: masked layers are already
/// positioned on a full-frame canvas.
fn centred_position(input: &VideoInput<'_>) -> [String; 2] {
    let (x, y) = if input.clip.clip.props.mask.is_some() {
        (0., 0.)
    } else {
        placement(input)
    };
    [format!("(W-w)/2+{x}"), format!("(H-h)/2+{y}")]
}

/// Positions the layer on a transparent frame and multiplies its alpha by the mask.
fn append_mask(chain: &mut String, input: &VideoInput<'_>, mask: &Path) {
    let i = input.index;
    let (w, h) = input.size;
    let fps = format!("{}/{}", input.project.fps.num, input.project.fps.den);
    let (x, y) = placement(input);
    let script = filter_path(mask);
    chain.push_str(&format!(
        "[mask-layer-{i}];color=c=black@0:s={w}x{h}:r={fps},format=rgba[mask-canvas-{i}];[mask-canvas-{i}][mask-layer-{i}]overlay=x=(W-w)/2+{x}:y=(H-h)/2+{y}:shortest=1:format=auto,format=rgba,split=2[mask-color-{i}][mask-alpha-{i}];[mask-alpha-{i}]alphaextract[mask-coverage-{i}];movie='{script}':f=concat,setpts=PTS-STARTPTS,fps={fps},format=rgba,alphaextract[mask-shape-{i}];[mask-coverage-{i}][mask-shape-{i}]blend=all_mode=multiply:shortest=1[mask-result-{i}];[mask-color-{i}][mask-result-{i}]alphamerge"
    ));
}
fn filter_path(path: &Path) -> String {
    media::clean_path(path)
        .to_string_lossy()
        .replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "'\\''")
}

fn geometry(input: &VideoInput<'_>) -> (u32, u32, String) {
    let rc = input.clip;
    let cp = &rc.clip.props;
    let (w, h) = input.size;
    let cw = (rc.width as f64 * (1. - cp.crop_left - cp.crop_right)).max(1.);
    let ch = (rc.height as f64 * (1. - cp.crop_top - cp.crop_bottom)).max(1.);
    let fit = (w as f64 / cw).min(h as f64 / ch);
    let (sx, sy) = if cp.transform_on_canvas() {
        (1., 1.)
    } else {
        (cp.scale, cp.vertical_scale())
    };
    let rw = (cw * fit * sx).round().max(2.) as u32;
    let rh = (ch * fit * sy).round().max(2.) as u32;
    let crop = if [cp.crop_left, cp.crop_right, cp.crop_top, cp.crop_bottom]
        .iter()
        .all(|v| *v == 0.)
    {
        String::new()
    } else {
        format!(
            ",crop=iw*{}:ih*{}:iw*{}:ih*{}",
            1. - cp.crop_left - cp.crop_right,
            1. - cp.crop_top - cp.crop_bottom,
            cp.crop_left,
            cp.crop_top
        )
    };
    (rw, rh, crop)
}
/// Scales the visible part of a title's image into the fitted picture of `size`, with a
/// margin for the pixels its scaling filter blends in.
fn title_content(input: &VideoInput<'_>, size: (u32, u32)) -> Option<Rect> {
    let rc = input.clip;
    if input.source_index.is_some() || rc.clip.props.corner_radius != 0. {
        return None;
    }
    let area = super::title_bounds::visible(rc)?;
    let fitted = Rect::centred(size, input.size);
    let [across, down] = [(size.0, rc.width), (size.1, rc.height)]
        .map(|(output, source)| f64::from(output) / f64::from(source));
    let span = |start: i64, length: i64, scale: f64| {
        let from = (start as f64 * scale).floor() as i64 - 2;
        let to = ((start + length) as f64 * scale).ceil() as i64 + 2;
        (from, to - from)
    };
    let (x, width) = span(area.x, area.width, across);
    let (y, height) = span(area.y, area.height, down);
    Some(Rect {
        x: fitted.x + x,
        y: fitted.y + y,
        width,
        height,
    })
}

/// The motion transform of a fitted picture, or its plain position. `altered` pictures had
/// an effect applied, which can draw outside what the source shows.
fn place(input: &VideoInput<'_>, size: (u32, u32), altered: bool) -> Result<Placed, String> {
    let c = &input.clip.clip;
    if !c.props.transform_on_canvas() {
        let [x, y] = centred_position(input);
        return Ok(Placed {
            chain: String::new(),
            x,
            y,
        });
    }
    let local = input.project.fps.seconds(input.start - c.start);
    let transition = transitions::transition_filter(c, local, &input.project.fps);
    picture_transform::place(
        input,
        &Picture {
            size,
            content: if altered {
                None
            } else {
                title_content(input, size)
            },
            whole_canvas: input.mask.is_some()
                || !transition.is_empty()
                || c.props.grade.sharpen > 0.,
        },
    )
}

fn append_adjustments(chain: &mut String, input: &VideoInput<'_>) {
    let c = &input.clip.clip;
    if c.props.grade.sharpen > 0. {
        let s = c.props.grade.sharpen;
        let matrix = format!("0 {} 0 {} {} {} 0 {} 0", -s, -s, 1. + 4. * s, -s, -s);
        chain.push_str(&format!(
            ",convolution=0m='{matrix}':1m='{matrix}':2m='{matrix}':0rdiv=1:1rdiv=1:2rdiv=1"
        ));
    }
    if let Some(lut) = input.lut {
        chain.push_str(&format!(
            ",format=rgba,lut3d=file='{}':interp=trilinear",
            filter_path(lut)
        ));
    }
    // Keyed opacity is applied with the motion transform instead.
    let keyed_opacity = c
        .props
        .keyframes
        .as_ref()
        .is_some_and(|k| !k.opacity.is_empty());
    if c.props.opacity != 1. && !keyed_opacity {
        chain.push_str(&format!(
            ",format=rgba,colorchannelmixer=aa={}",
            c.props.opacity
        ));
    }
    let transition = transitions::transition_filter(
        c,
        input.project.fps.seconds(input.start - c.start),
        &input.project.fps,
    );
    if !transition.is_empty() {
        chain.push_str(",format=rgba");
        chain.push_str(&transition);
    }
    if c.props.rotation != 0. && !c.props.transform_on_canvas() {
        let rotation = c.props.rotation * std::f64::consts::PI / 180.;
        chain.push_str(&format!(
            ",format=rgba,rotate={rotation}:ow=rotw({rotation}):oh=roth({rotation}):c=none"
        ));
    }
}
/// The filters drawing one layer as `[v{index}]`, and where to overlay it.
pub(super) fn layer(input: &VideoInput<'_>) -> Result<Placed, String> {
    let i = input.index;
    let c = &input.clip.clip;
    let fps = format!("{}/{}", input.project.fps.num, input.project.fps.den);
    if let Some(source) = input.source_index {
        if super::source_effects::whole_layer(c, input.start) {
            return Ok(Placed {
                chain: format!("[{source}:v]setpts=PTS-STARTPTS,format=rgba[v{i}]"),
                x: "0".into(),
                y: "0".into(),
            });
        }
    }
    let (rw, rh, crop) = geometry(input);
    let local = input.start - c.start;
    let effect = if c.props.effect_active(local) {
        spatial::filter(c, local)
    } else {
        String::new()
    };
    let source = input.source_index.unwrap_or(i);
    // Pre-decoded source-effect inputs already start at the interval.
    let trim = if input.source_index.is_none() {
        super::encoding::trim_prefix(input.clip, input.start, input.project, false)
    } else {
        String::new()
    };
    let mut chain = format!("[{source}:v]{trim}setpts=PTS-STARTPTS,fps={fps}");
    if !effect.is_empty() && (c.props.effect_strength < 1. || c.props.has_effect_keys()) {
        let strength = if c.props.has_effect_keys() {
            let expr = super::animation::keyed_or(
                c,
                "effectStrength",
                input.project.fps.fps(),
                &format!("(N-1+{local})"),
                c.props.effect_strength,
            );
            format!("clip({expr},0,1)")
        } else {
            c.props.effect_strength.to_string()
        };
        chain.push_str(&format!(",format=rgba,split=2[effect-base-{i}][effect-work-{i}];[effect-work-{i}]null{effect}[effect-result-{i}];[effect-base-{i}][effect-result-{i}]blend=all_expr='A*(1-{strength})+B*{strength}':shortest=1,format=rgba"));
    } else {
        chain.push_str(&effect);
    }
    chain.push_str(&crop);
    chain.push_str(&super::picture_transform::rounded_corners(
        c,
        input.start - c.start,
        input.project.fps.fps(),
    ));
    if !crop.is_empty()
        || rw != input.clip.width
        || rh != input.clip.height
        || c.props.puppet.is_some()
    {
        chain.push_str(&format!(",scale={rw}:{rh}:flags=bilinear"));
    }
    if c.props.video.flip_horizontal {
        chain.push_str(",hflip");
    }
    if c.props.video.flip_vertical {
        chain.push_str(",vflip");
    }
    let placed = place(input, (rw, rh), !effect.is_empty())?;
    chain.push_str(&placed.chain);
    append_adjustments(&mut chain, input);
    if let Some(mask) = input.mask {
        append_mask(&mut chain, input, mask);
    }
    chain.push_str(&format!("[v{i}]"));
    Ok(Placed { chain, ..placed })
}
