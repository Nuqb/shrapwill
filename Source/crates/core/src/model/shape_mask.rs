//! Shape masks attached to a clip's picture. A shape
//! is described relative to the clip's placed picture and converted to a
//! frame-anchored `ClipMask` polygon when rendering (see `render::plan`), so the
//! preview and export share the existing mask renderers.
use super::{ClipMask, MaskKey, Properties};
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

pub const SHAPES: [&str; 5] = ["rectangle", "ellipse", "rounded_rectangle", "star", "heart"];
const CURVE_POINTS: usize = 64;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ShapeMask {
    pub shape: String,
    /// Center offset from the picture's center, as fractions of its width/height.
    pub x: f64,
    pub y: f64,
    /// Size as fractions of the picture's width/height.
    pub width: f64,
    pub height: f64,
    /// Degrees, clockwise, relative to the picture.
    pub rotation: f64,
    /// Corner radius for rounded rectangles, as a fraction of the shorter side.
    pub radius: f64,
    /// Show everything except the shape.
    pub invert: bool,
}
impl Default for ShapeMask {
    fn default() -> Self {
        Self {
            shape: "rectangle".into(),
            x: 0.,
            y: 0.,
            width: 0.5,
            height: 0.5,
            rotation: 0.,
            radius: 0.2,
            invert: false,
        }
    }
}

/// The placed picture: center in project pixels, size in pixels, rotation in degrees.
pub struct Placement {
    pub center: [f64; 2],
    pub size: [f64; 2],
    pub rotation: f64,
    pub frame: [f64; 2],
}

impl Placement {
    /// Where a clip's picture sits, using the same fit rule as the renderers.
    pub fn of(props: &Properties, media: [f64; 2], frame: [f64; 2]) -> Self {
        let cw = (media[0] * (1. - props.crop_left - props.crop_right)).max(1.);
        let ch = (media[1] * (1. - props.crop_top - props.crop_bottom)).max(1.);
        let fit = (frame[0] / cw).min(frame[1] / ch);
        let sy = props.vertical_scale();
        let shifted = rotate(
            [props.anchor_x * props.scale, props.anchor_y * sy],
            props.rotation,
        );
        Self {
            center: [
                frame[0] / 2. + props.x + props.anchor_x - shifted[0],
                frame[1] / 2. + props.y + props.anchor_y - shifted[1],
            ],
            size: [cw * fit * props.scale, ch * fit * sy],
            rotation: props.rotation,
            frame,
        }
    }
}

fn outline(mask: &ShapeMask) -> Vec<[f64; 2]> {
    let ring = |n: usize, f: &dyn Fn(f64) -> [f64; 2]| -> Vec<[f64; 2]> {
        (0..n).map(|i| f(i as f64 / n as f64 * 2. * PI)).collect()
    };
    match mask.shape.as_str() {
        "ellipse" => ring(CURVE_POINTS, &|a| [0.5 * a.cos(), 0.5 * a.sin()]),
        "rounded_rectangle" => rounded(mask),
        "star" => (0..10)
            .map(|i| {
                let a = -PI / 2. + i as f64 * PI / 5.;
                let r = if i % 2 == 0 { 0.5 } else { 0.2 };
                [r * a.cos(), r * a.sin()]
            })
            .collect(),
        "heart" => ring(CURVE_POINTS, &|t| {
            let x = 16. * t.sin().powi(3);
            let y = 13. * t.cos() - 5. * (2. * t).cos() - 2. * (3. * t).cos() - (4. * t).cos();
            [x / 34., -y / 30. + 0.05]
        }),
        _ => vec![[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]],
    }
}

fn rounded(mask: &ShapeMask) -> Vec<[f64; 2]> {
    // Radius is a fraction of the shorter side; corners scale with the aspect.
    let shorter = mask.width.min(mask.height).max(1e-6);
    let rx = (mask.radius.clamp(0., 0.5) * shorter / mask.width.max(1e-6)).min(0.5);
    let ry = (mask.radius.clamp(0., 0.5) * shorter / mask.height.max(1e-6)).min(0.5);
    let corners = [
        ([0.5 - rx, 0.5 - ry], 0.),
        ([-0.5 + rx, 0.5 - ry], PI / 2.),
        ([-0.5 + rx, -0.5 + ry], PI),
        ([0.5 - rx, -0.5 + ry], 1.5 * PI),
    ];
    let steps = CURVE_POINTS / 4;
    corners
        .iter()
        .flat_map(|([cx, cy], start)| {
            (0..=steps).map(move |i| {
                let a = start + i as f64 / steps as f64 * PI / 2.;
                [cx + rx * a.cos(), cy + ry * a.sin()]
            })
        })
        .collect()
}

fn rotate([x, y]: [f64; 2], degrees: f64) -> [f64; 2] {
    let (s, c) = degrees.to_radians().sin_cos();
    [x * c - y * s, x * s + y * c]
}

/// Signed area, to give holes the opposite winding of the frame for nonzero fill.
fn area(points: &[[f64; 2]]) -> f64 {
    points
        .iter()
        .zip(points.iter().cycle().skip(1))
        .map(|(a, b)| a[0] * b[1] - b[0] * a[1])
        .sum::<f64>()
        / 2.
}

impl ShapeMask {
    pub fn placed_mask(&self, props: &Properties, media: [f64; 2], frame: [f64; 2]) -> ClipMask {
        self.to_clip_mask(&Placement::of(props, media, frame))
    }

    pub fn valid(&self) -> bool {
        SHAPES.contains(&self.shape.as_str())
            && [
                self.x,
                self.y,
                self.width,
                self.height,
                self.rotation,
                self.radius,
            ]
            .iter()
            .all(|v| v.is_finite())
            && self.width > 0.
            && self.height > 0.
            && self.width <= 10.
            && self.height <= 10.
            && self.x.abs() <= 10.
            && self.y.abs() <= 10.
    }

    /// The shape as a frame-anchored mask for a picture placed at `at`.
    pub fn to_clip_mask(&self, at: &Placement) -> ClipMask {
        let mut path: Vec<[f64; 2]> = outline(self)
            .into_iter()
            .map(|[x, y]| {
                let local = rotate([x * self.width, y * self.height], self.rotation);
                let picture = [
                    (local[0] + self.x) * at.size[0],
                    (local[1] + self.y) * at.size[1],
                ];
                let placed = rotate(picture, at.rotation);
                [
                    (at.center[0] + placed[0]) / at.frame[0],
                    (at.center[1] + placed[1]) / at.frame[1],
                ]
            })
            .collect();
        let mut paths = vec![];
        if self.invert {
            let frame = vec![[-1., -1.], [2., -1.], [2., 2.], [-1., 2.]];
            if area(&frame).signum() == area(&path).signum() {
                path.reverse();
            }
            paths.push(frame);
        }
        paths.push(path);
        ClipMask {
            keys: vec![MaskKey {
                at: 0.,
                opacity: 1.,
                paths,
            }],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn placement() -> Placement {
        Placement {
            center: [960., 540.],
            size: [1920., 1080.],
            rotation: 0.,
            frame: [1920., 1080.],
        }
    }
    #[test]
    fn rectangles_map_onto_the_placed_picture() {
        let mask = ShapeMask {
            x: 0.25,
            ..Default::default()
        };
        let path = &mask.to_clip_mask(&placement()).keys[0].paths[0];
        assert_eq!(path[0], [0.5, 0.25]);
        assert_eq!(path[2], [1., 0.75]);
    }
    #[test]
    fn every_shape_is_closed_valid_and_inverts_with_opposite_winding() {
        for shape in SHAPES {
            let mask = ShapeMask {
                shape: shape.into(),
                invert: true,
                ..Default::default()
            };
            assert!(mask.valid(), "{shape}");
            let clip_mask = mask.to_clip_mask(&placement());
            clip_mask.validate().unwrap();
            let paths = &clip_mask.keys[0].paths;
            assert_eq!(paths.len(), 2);
            assert!(
                area(&paths[0]).signum() != area(&paths[1]).signum(),
                "{shape}"
            );
        }
        assert!(!ShapeMask {
            shape: "triangle".into(),
            ..Default::default()
        }
        .valid());
    }
}
