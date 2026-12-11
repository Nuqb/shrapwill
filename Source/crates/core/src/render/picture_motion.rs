//! Per-frame placement of an animated picture, and the part of the canvas it passes through.
use super::expression::{Expression, Registers};

/// Largest error, in pixels, of a tabulated coordinate: the step of `perspective`'s own
/// fixed-point positions.
pub(super) const TOLERANCE: f64 = 1. / 256.;
/// Boxes covering more of the canvas than this save too little to be worth cropping to.
const WORTHWHILE: f64 = 0.8;

/// A rectangle of whole canvas pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Rect {
    pub x: i64,
    pub y: i64,
    pub width: i64,
    pub height: i64,
}

impl Rect {
    pub(super) fn canvas((width, height): (u32, u32)) -> Self {
        Self {
            x: 0,
            y: 0,
            width: i64::from(width),
            height: i64::from(height),
        }
    }

    /// Where a picture of `size` sits when centred on `canvas`.
    pub(super) fn centred(size: (u32, u32), canvas: (u32, u32)) -> Self {
        let [width, height] = [size.0, size.1].map(i64::from);
        Self {
            x: (i64::from(canvas.0) - width) / 2,
            y: (i64::from(canvas.1) - height) / 2,
            width,
            height,
        }
    }

    pub(super) fn intersect(&self, other: &Self) -> Self {
        let (x, y) = (self.x.max(other.x), self.y.max(other.y));
        let right = (self.x + self.width).min(other.x + other.width);
        let bottom = (self.y + self.height).min(other.y + other.height);
        Self {
            x,
            y,
            width: (right - x).max(0),
            height: (bottom - y).max(0),
        }
    }

    fn area(&self) -> f64 {
        self.width as f64 * self.height as f64
    }
}

/// Maps a canvas pixel to the picture position it shows.
#[derive(Clone, Copy, Debug)]
pub(super) struct Placement {
    origin: [f64; 2],
    across: [f64; 2],
    down: [f64; 2],
}

impl Placement {
    pub(super) fn source(&self, x: f64, y: f64) -> [f64; 2] {
        [0, 1].map(|axis| self.origin[axis] + x * self.across[axis] + y * self.down[axis])
    }

    /// The canvas position showing the picture position `(x, y)`.
    fn canvas(&self, x: f64, y: f64) -> [f64; 2] {
        let determinant = self.across[0] * self.down[1] - self.across[1] * self.down[0];
        let (x, y) = (x - self.origin[0], y - self.origin[1]);
        [
            (x * self.down[1] - y * self.down[0]) / determinant,
            (y * self.across[0] - x * self.across[1]) / determinant,
        ]
    }

    /// Whether both placements agree within the tolerance everywhere on the canvas.
    pub(super) fn matches(&self, other: &Self, canvas: Rect) -> bool {
        corners(canvas).iter().all(|&(x, y)| {
            let (a, b) = (self.source(x, y), other.source(x, y));
            (a[0] - b[0]).abs() <= TOLERANCE && (a[1] - b[1]).abs() <= TOLERANCE
        })
    }
}

/// The placement that leaves a picture where it is.
pub(super) const UNMOVED: Placement = Placement {
    origin: [0., 0.],
    across: [1., 0.],
    down: [0., 1.],
};

/// Corners in `perspective`'s order, one pixel outside `rect` on every side: the picture
/// carries a transparent border there, which samples beyond its edge are clamped to.
pub(super) fn corners(rect: Rect) -> [(f64, f64); 4] {
    let (left, top) = (rect.x as f64 - 1., rect.y as f64 - 1.);
    let (right, bottom) = (
        (rect.x + rect.width) as f64 + 1.,
        (rect.y + rect.height) as f64 + 1.,
    );
    [(left, top), (right, top), (left, bottom), (right, bottom)]
}

/// Evaluates placements from the coordinate expression of a clip's transform.
pub(super) struct Motion {
    coordinates: Expression,
    size: (u32, u32),
}

impl Motion {
    /// `coordinates` stores the picture position of canvas pixel `X`,`Y` at clip-local
    /// frame `T` in registers 3 and 4.
    pub(super) fn new(coordinates: &str, size: (u32, u32)) -> Result<Self, String> {
        Ok(Self {
            coordinates: Expression::parse(&format!("{coordinates}0"), &["T", "X", "Y"])?,
            size,
        })
    }

    pub(super) fn at(&self, time: f64) -> Placement {
        let source = |x: f64, y: f64| {
            let mut registers = Registers::default();
            self.coordinates.value(&[time, x, y], &mut registers);
            [registers[3], registers[4]]
        };
        let (width, height) = (f64::from(self.size.0), f64::from(self.size.1));
        let origin = source(0., 0.);
        let step = |end: [f64; 2], length: f64| [0, 1].map(|i| (end[i] - origin[i]) / length);
        Placement {
            origin,
            across: step(source(width, 0.), width),
            down: step(source(0., height), height),
        }
    }
}

/// The equally sized boxes a moving picture is read from and drawn into.
#[derive(Clone, Copy, Debug)]
pub(super) struct Boxes {
    pub source: Rect,
    pub output: Rect,
}

impl Boxes {
    pub(super) fn whole(canvas: Rect) -> Self {
        Self {
            source: canvas,
            output: canvas,
        }
    }

    /// The boxes holding `content` and everywhere `placements` draw it on the canvas.
    pub(super) fn around(content: Rect, placements: &[Placement], canvas: Rect) -> Self {
        let output = drawn(content, placements, canvas);
        let width = content.width.max(output.width);
        let height = content.height.max(output.height);
        let place = |rect: Rect| Rect {
            x: rect.x.min(canvas.width - width),
            y: rect.y.min(canvas.height - height),
            width,
            height,
        };
        let boxes = Self {
            source: place(content),
            output: place(output),
        };
        if boxes.source.area() > canvas.area() * WORTHWHILE {
            Self::whole(canvas)
        } else {
            boxes
        }
    }
}

/// The canvas pixels `content` touches in any of `placements`.
fn drawn(content: Rect, placements: &[Placement], canvas: Rect) -> Rect {
    let (left, top) = (content.x as f64 - 1., content.y as f64 - 1.);
    let (right, bottom) = (
        (content.x + content.width) as f64,
        (content.y + content.height) as f64,
    );
    let mut low = [f64::INFINITY; 2];
    let mut high = [f64::NEG_INFINITY; 2];
    for placement in placements {
        for (x, y) in [(left, top), (right, top), (left, bottom), (right, bottom)] {
            let point = placement.canvas(x, y);
            for axis in 0..2 {
                low[axis] = low[axis].min(point[axis]);
                high[axis] = high[axis].max(point[axis]);
            }
        }
    }
    let limit = [canvas.width, canvas.height].map(|length| length as f64);
    let low = [0, 1].map(|i| low[i].floor().clamp(0., limit[i] - 1.) as i64);
    let high = [0, 1].map(|i| (high[i].ceil() + 1.).clamp(0., limit[i]) as i64);
    Rect {
        x: low[0],
        y: low[1],
        width: (high[0] - low[0]).max(1),
        height: (high[1] - low[1]).max(1),
    }
}

#[cfg(test)]
#[path = "picture_motion_tests.rs"]
mod tests;
