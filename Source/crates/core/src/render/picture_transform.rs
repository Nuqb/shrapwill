use super::animation::{keyed_or, property};
use super::expression::{self, Expression, Registers};
use super::picture_motion::{corners, Boxes, Motion, Placement, Rect, TOLERANCE, UNMOVED};
use super::video::VideoInput;
use crate::{Clip, Project};

pub(super) fn rounded_corners(c: &Clip, offset: i64, fps: f64) -> String {
    let p = &c.props;
    let keyed = p
        .keyframes
        .as_ref()
        .is_some_and(|keys| !keys.corner_radius.is_empty());
    if p.corner_radius == 0. && !keyed {
        return String::new();
    }
    let radius = keyed_or(
        c,
        "cornerRadius",
        fps,
        &format!("N+{offset}"),
        p.corner_radius,
    );
    // Keys that hold the radius at zero leave the picture untouched.
    if radius.parse::<f64>() == Ok(0.) {
        return String::new();
    }
    format!(",format=gbrap,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='st(0,({radius})*min(W,H));alpha(X,Y)*clip(ld(0)+0.5-hypot(max(0,abs(X+0.5-W/2)-W/2+ld(0)),max(0,abs(Y+0.5-H/2)-H/2+ld(0))),0,1)',format=rgba")
}

struct TransformSample<'a> {
    clip: &'a Clip,
    time: &'a str,
    fps: f64,
    output_scale: f64,
}

impl TransformSample<'_> {
    fn keyed(&self, field: &str, fallback: f64) -> String {
        keyed_or(self.clip, field, self.fps, self.time, fallback)
    }

    fn preset(&self, field: &str) -> String {
        property(self.clip, field, self.time)
    }

    fn coordinates(&self) -> String {
        self.coordinates_at(&PER_PIXEL)
    }

    /// The transform evaluated here rather than by FFmpeg; `time` must be `T`.
    fn motion(&self, size: (u32, u32)) -> Result<Motion, String> {
        let coordinates = self.coordinates_at(&Pixel {
            x: "X",
            y: "Y",
            width: &size.0.to_string(),
            height: &size.1.to_string(),
        });
        Motion::new(&coordinates, size)
    }

    /// Stores the source position for `at` in registers 3 and 4 (registers 0..6 are used).
    fn coordinates_at(&self, at: &Pixel<'_>) -> String {
        // Invert the clip transform around the fitted picture's anchor to find source pixels.
        let p = &self.clip.props;
        let x = self.preset("Position_x");
        let y = self.preset("Position_y");
        let base_x = self.keyed("x", p.x);
        let base_y = self.keyed("y", p.y);
        let angle = self.preset("Rotation");
        let rotation = self.keyed("rotation", p.rotation);
        let width = self.keyed("scale", p.scale);
        let height = self.keyed("scaleY", p.vertical_scale());
        let explicit_height =
            p.scale_y.is_some() || p.keyframes.as_ref().is_some_and(|k| !k.scale_y.is_empty());
        let height = if explicit_height {
            height
        } else {
            format!("({width})*{}", p.video.height_scale)
        };
        let sx = self.preset("Scale_x");
        let sy = self.preset("Scale_y");
        let ax = self.keyed("anchorX", p.anchor_x);
        let ay = self.keyed("anchorY", p.anchor_y);
        let output = self.output_scale;
        let (angle, cos, sin) = if angle == "0" && rotation == p.rotation.to_string() {
            let radians = p.rotation.to_radians();
            (
                String::new(),
                radians.cos().to_string(),
                radians.sin().to_string(),
            )
        } else {
            (
                format!("st(0,({angle}+{rotation})*PI/180);"),
                "cos(ld(0))".into(),
                "sin(ld(0))".into(),
            )
        };
        let scale_x = format!("max(0.0001,({sx})*({width}))");
        let scale_y = format!("max(0.0001,({sy})*({height}))");
        let Pixel {
            x: px,
            y: py,
            width: w,
            height: h,
        } = at;
        format!("{angle}st(5,({ax})*{output});st(6,({ay})*{output});st(1,{px}+0.5-{w}/2-({x})*{w}-({base_x})*{output}-ld(5));st(2,{py}+0.5-{h}/2-({y})*{h}-({base_y})*{output}-ld(6));st(3,(ld(1)*{cos}+ld(2)*{sin})/({scale_x})+{w}/2-0.5+ld(5));st(4,(-ld(1)*{sin}+ld(2)*{cos})/({scale_y})+{h}/2-0.5+ld(6));")
    }
}

/// An output pixel and the canvas size, as expression text.
struct Pixel<'a> {
    x: &'a str,
    y: &'a str,
    width: &'a str,
    height: &'a str,
}

/// The pixel `geq` is evaluating.
const PER_PIXEL: Pixel<'static> = Pixel {
    x: "X",
    y: "Y",
    width: "W",
    height: "H",
};

const SAMPLE_XY: &str = "clip(ld(3),0,W-1),clip(ld(4),0,H-1)";
const SAMPLE_COVERAGE: &str = "between(ld(3),0,W-1)*between(ld(4),0,H-1)";

/// FFmpeg evaluates this bounded loop once per output pixel and channel. Registers
/// 0..6 belong to coordinates, 7 is the sample index, and 8/9 accumulate coverage and colour.
fn keyed_shutter(current: &TransformSample<'_>, channel: &str) -> String {
    let video = &current.clip.props.video;
    let exposure = current.keyed("motionBlur", video.motion_blur);
    let exposure = format!("clip({exposure},0,1)");
    let phase = if video.shutter_phase.is_none()
        && current
            .clip
            .props
            .keyframes
            .as_ref()
            .is_none_or(|keys| keys.shutter_phase.is_empty())
    {
        format!("-({exposure})")
    } else {
        let degrees = current.keyed(
            "shutterPhase",
            video.shutter_phase.unwrap_or(-360. * video.motion_blur),
        );
        format!("clip({degrees},-360,360)/360")
    };
    let samples = current.keyed(
        "shutterSamples",
        f64::from(video.shutter_samples.unwrap_or(3)),
    );
    let count = format!("round(clip({samples},2,32))");
    let time = format!(
        "clip(({})+if(gt({exposure},0),({phase})+({exposure})*ld(7)/(({count})-1),0),0,{})",
        current.time,
        current.clip.duration - 1
    );
    let coordinates = TransformSample {
        time: &time,
        ..*current
    }
    .coordinates();
    let weight = format!("({SAMPLE_COVERAGE})*alpha({SAMPLE_XY})");
    let (sum, result) = if channel == "alpha" {
        (format!("st(8,ld(8)+{weight})"), format!("ld(8)/({count})"))
    } else {
        (
            format!("st(0,{weight});st(8,ld(8)+ld(0));st(9,ld(9)+ld(0)*{channel}({SAMPLE_XY}))"),
            "ld(9)/max(1,ld(8))".into(),
        )
    };
    format!("st(7,0);st(8,0);st(9,0);while(lt(ld(7),{count}),{coordinates}{sum};st(7,ld(7)+1));{result}")
}

/// A layer's filters and where its result goes on the canvas (`overlay`'s `x` and `y`).
pub(super) struct Placed {
    pub chain: String,
    pub x: String,
    pub y: String,
}

/// The picture a transform moves: its size once fitted to the canvas, and the part of it
/// (in canvas pixels) that can be visible, when known.
pub(super) struct Picture {
    pub size: (u32, u32),
    pub content: Option<Rect>,
    /// Later filters need the layer on the whole canvas.
    pub whole_canvas: bool,
}

/// Places an animated or anchored picture on the canvas. Transforms are evaluated once
/// per frame; only keyed shutter settings, which vary the sample count, sample per pixel.
/// The result covers just the area the picture passes through in this interval.
pub(super) fn place(input: &VideoInput<'_>, picture: &Picture) -> Result<Placed, String> {
    let c = &input.clip.clip;
    let current = sample(c, "T", input.project, input.size);
    if keyed_shutter_on(&c.props) {
        return Ok(keyed_shutter_on_canvas(input, &current));
    }
    let canvas = Rect::canvas(input.size);
    let frames = Frames::evaluate(&current, input)?;
    let fitted = Rect::centred(picture.size, input.size);
    let boxes = if picture.whole_canvas {
        Boxes::whole(canvas)
    } else {
        let content = picture.content.unwrap_or(fitted).intersect(&fitted);
        Boxes::around(content, &frames.placements.concat(), canvas)
    };
    let mut chain = String::from(",format=rgba");
    let output = if frames.still(canvas) {
        chain.push_str(&still(fitted, boxes.source));
        boxes.source
    } else {
        chain.push_str(&format!(",format=gbrap{}", extract(fitted, boxes.source)));
        chain.push_str(&warps(&frames, &boxes, input.index));
        boxes.output
    };
    chain.push_str(&fade(&frames.opacity, output, input.index));
    chain.push_str(",format=rgba");
    Ok(Placed {
        chain,
        x: output.x.to_string(),
        y: output.y.to_string(),
    })
}

/// The transform of `clip` at the clip-local frame named by `time`.
fn sample<'a>(
    clip: &'a Clip,
    time: &'a str,
    project: &Project,
    size: (u32, u32),
) -> TransformSample<'a> {
    TransformSample {
        clip,
        time,
        fps: project.fps.fps(),
        output_scale: f64::from(size.1) / f64::from(project.height),
    }
}

fn opacity(sample: &TransformSample<'_>) -> String {
    format!(
        "({})*({})",
        sample.preset("Opacity"),
        sample.keyed("opacity", 1.)
    )
}

fn keyed_shutter_on_canvas(input: &VideoInput<'_>, current: &TransformSample<'_>) -> Placed {
    let time = format!("N+{}", input.start - current.clip.start);
    let current = TransformSample {
        time: &time,
        ..*current
    };
    let (w, h) = input.size;
    let [r, g, b] = ["r", "g", "b"].map(|channel| keyed_shutter(&current, channel));
    let a = format!(
        "({})*({})",
        keyed_shutter(&current, "alpha"),
        opacity(&current)
    );
    Placed {
        chain: format!(
            ",format=rgba,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black@0,format=gbrap,geq=r='{r}':g='{g}':b='{b}':a='{a}':interpolation=bilinear,format=rgba"
        ),
        x: "0".into(),
        y: "0".into(),
    }
}

/// The motion of one interval: for each shutter sample, a placement per frame.
struct Frames {
    placements: Vec<Vec<Placement>>,
    opacity: Vec<f64>,
}

impl Frames {
    fn evaluate(current: &TransformSample<'_>, input: &VideoInput<'_>) -> Result<Self, String> {
        let clip = current.clip;
        let motion = current.motion(input.size)?;
        let first = input.start - clip.start;
        let last = (clip.duration - 1) as f64;
        let times: Vec<f64> = (first..first + input.frames.max(1))
            .map(|frame| frame as f64)
            .collect();
        let offsets = shutter_offsets(&clip.props).unwrap_or_default();
        let mut placements: Vec<Vec<_>> = offsets
            .iter()
            .map(|offset| {
                let sampled = times.iter().map(|t| (t + offset).clamp(0., last));
                sampled.map(|t| motion.at(t)).collect()
            })
            .collect();
        let canvas = Rect::canvas(input.size);
        let blurred = placements.iter().skip(1).any(|sample| {
            let pairs = sample.iter().zip(&placements[0]);
            pairs.into_iter().any(|(a, b)| !a.matches(b, canvas))
        });
        if offsets.is_empty() {
            placements.push(times.iter().map(|t| motion.at(*t)).collect());
        } else if !blurred {
            // Every sample of a picture at rest is the same one.
            placements.truncate(1);
        }
        let opacity = Expression::parse(&opacity(current), &["T"])?;
        Ok(Self {
            placements,
            opacity: times
                .iter()
                .map(|t| opacity.value(&[*t], &mut Registers::default()))
                .collect(),
        })
    }

    /// Whether the picture stays exactly where it was fitted.
    fn still(&self, canvas: Rect) -> bool {
        self.placements
            .iter()
            .flatten()
            .all(|placement| placement.matches(&UNMOVED, canvas))
    }
}

/// Frames a blurred picture must rest for to be exported apart from its movement.
const RESTING_FRAMES: i64 = 6;

/// Interval edges where a motion-blurred picture starts or stops moving: at rest it needs
/// one warp per frame rather than one for every shutter sample.
pub(super) fn add_boundaries(points: &mut Vec<i64>, clip: &Clip, project: &Project) {
    let Some(offsets) = shutter_offsets(&clip.props).filter(|_| !keyed_shutter_on(&clip.props))
    else {
        return;
    };
    let size = (project.width, project.height);
    let Ok(motion) = sample(clip, "T", project, size).motion(size) else {
        return;
    };
    let last = (clip.duration - 1) as f64;
    let ends = [offsets[0], offsets[offsets.len() - 1]];
    let resting = |frame: i64| {
        let [a, b] = ends.map(|offset| motion.at((frame as f64 + offset).clamp(0., last)));
        a.matches(&b, Rect::canvas(size))
    };
    let mut rest = None;
    for frame in 0..=clip.duration {
        if frame < clip.duration && resting(frame) {
            rest.get_or_insert(frame);
        } else if let Some(from) = rest.take() {
            if frame - from >= RESTING_FRAMES {
                points.extend([clip.start + from, clip.start + frame]);
            }
        }
    }
}

fn keyed_shutter_on(props: &crate::Properties) -> bool {
    props.video.motion_blur_enabled
        && props.animated()
        && props.keyframes.as_ref().is_some_and(|keys| {
            !keys.motion_blur.is_empty()
                || !keys.shutter_phase.is_empty()
                || !keys.shutter_samples.is_empty()
        })
}

/// Frame offsets of the shutter samples for fixed motion blur, or `None` without blur.
fn shutter_offsets(props: &crate::Properties) -> Option<Vec<f64>> {
    let video = &props.video;
    let amount = video.motion_blur;
    if !video.motion_blur_enabled || !props.animated() || amount <= 0. {
        return None;
    }
    let count = video.shutter_samples.unwrap_or(3);
    let phase = video.shutter_phase.unwrap_or(-amount * 360.) / 360.;
    Some(
        (0..count)
            .map(|i| phase + amount * f64::from(i) / f64::from(count - 1))
            .collect(),
    )
}

/// Cuts `source` out of the picture fitted at `fitted`, with a transparent border around it.
fn extract(fitted: Rect, source: Rect) -> String {
    let part = fitted.intersect(&source);
    format!(
        "{},pad={}:{}:{}:{}:color=black@0",
        crop(fitted, part),
        source.width + 2,
        source.height + 2,
        part.x - source.x + 1,
        part.y - source.y + 1
    )
}

/// The same area without a border, for pictures that need no warp.
fn still(fitted: Rect, source: Rect) -> String {
    let part = fitted.intersect(&source);
    let mut chain = crop(fitted, part);
    if part != source {
        chain.push_str(&format!(
            ",pad={}:{}:{}:{}:color=black@0",
            source.width,
            source.height,
            part.x - source.x,
            part.y - source.y
        ));
    }
    chain
}

fn crop(fitted: Rect, part: Rect) -> String {
    if part == fitted {
        return String::new();
    }
    format!(
        ",crop={}:{}:{}:{}",
        part.width,
        part.height,
        part.x - fitted.x,
        part.y - fitted.y
    )
}

/// Warps the bordered source box into the output box. Motion blur warps the same source
/// frame to each subframe placement, then averages the premultiplied samples so colour is
/// weighted by coverage and alpha stays straight.
fn warps(frames: &Frames, boxes: &Boxes, index: usize) -> String {
    if let [sample] = &frames.placements[..] {
        return warp(sample, boxes);
    }
    let label = format!("transform-{index}");
    let count = frames.placements.len();
    let outputs: String = (0..count)
        .map(|i| format!("[{label}-sample-{i}]"))
        .collect();
    let mut graph = format!(",split={count}{outputs}");
    let mut warped = String::new();
    for (i, sample) in frames.placements.iter().enumerate() {
        let warp = warp(sample, boxes);
        graph.push_str(&format!(
            ";[{label}-sample-{i}]null{warp},premultiply=inplace=1[{label}-warped-{i}]"
        ));
        warped.push_str(&format!("[{label}-warped-{i}]"));
    }
    graph.push_str(&format!(
        ";{warped}mix=inputs={count},unpremultiply=inplace=1"
    ));
    graph
}

/// Maps the output box's corners to the picture once per frame; `perspective` then takes
/// the same bilinear samples `geq` would. It clamps samples to the input edge, so the
/// transparent one-pixel border makes uncovered pixels transparent.
fn warp(sample: &[Placement], boxes: &Boxes) -> String {
    let border = [boxes.source.x - 1, boxes.source.y - 1].map(|edge| edge as f64);
    let mut constant = true;
    let options: Vec<String> = corners(boxes.output)
        .into_iter()
        .enumerate()
        .map(|(corner, (x, y))| {
            let [x, y] = [0, 1].map(|axis| {
                let values: Vec<f64> = sample
                    .iter()
                    .map(|placement| placement.source(x, y)[axis] - border[axis])
                    .collect();
                // `perspective` numbers frames from 1.
                let table = expression::table(&values, "in", 1, TOLERANCE);
                constant &= !table.contains("in");
                table
            });
            format!("x{corner}='{x}':y{corner}='{y}'")
        })
        .collect();
    format!(
        ",perspective={}:interpolation=linear:sense=source:eval={},crop=iw-2:ih-2:1:1",
        options.join(":"),
        if constant { "init" } else { "frame" }
    )
}

/// Animated opacity is one value per frame: evaluate it on a single pixel, stretch that
/// over the layer and multiply. Colour channels are multiplied by 255, which keeps them.
fn fade(opacity: &[f64], area: Rect, index: usize) -> String {
    /// Half of one 8-bit step.
    const VISIBLE: f64 = 0.5 / 255.;
    let opacity: Vec<f64> = opacity.iter().map(|value| value.clamp(0., 1.)).collect();
    if opacity.iter().all(|value| 1. - value < VISIBLE) {
        return String::new();
    }
    let table = expression::table(&opacity, "N", 0, VISIBLE / 2.);
    let Rect { width, height, .. } = area;
    let label = format!("transform-{index}");
    format!(
        ",split[{label}-layer][{label}-pixel];[{label}-pixel]crop=1:1:0:0,geq=r='255':g='255':b='255':a='255*clip({table},0,1)',scale={width}:{height}:flags=neighbor[{label}-opacity];[{label}-layer][{label}-opacity]blend=all_mode=multiply"
    )
}

#[cfg(test)]
#[path = "transform_tests.rs"]
mod tests;
