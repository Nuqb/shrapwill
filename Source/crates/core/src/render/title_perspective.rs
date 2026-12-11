use crate::TitlePerspective;
use resvg::tiny_skia::{Pixmap, PixmapPaint, Transform};

struct Projection {
    horizontal: [f64; 3],
    vertical: [f64; 3],
    depth: f64,
}

impl Projection {
    fn new(settings: &TitlePerspective, extent: f64) -> Self {
        let (sx, cx) = settings.x.to_radians().sin_cos();
        let (sy, cy) = settings.y.to_radians().sin_cos();
        let (sz, cz) = settings.z.to_radians().sin_cos();
        Self {
            horizontal: [cz * cy, sz * cy, -sy],
            vertical: [cz * sy * sx - sz * cx, sz * sy * sx + cz * cx, cy * sx],
            depth: settings.strength / (150. * extent),
        }
    }

    fn source_point(&self, x: f64, y: f64) -> Option<(f64, f64)> {
        // Invert the projection of the rotated title plane for this output pixel.
        let [hx, hy, hz] = self.horizontal;
        let [vx, vy, vz] = self.vertical;
        let a = hx - x * self.depth * hz;
        let b = vx - x * self.depth * vz;
        let c = hy - y * self.depth * hz;
        let d = vy - y * self.depth * vz;
        let det = a * d - b * c;
        if det.abs() < 1e-8 {
            return None;
        }
        Some(((d * x - b * y) / det, (a * y - c * x) / det))
    }
}

pub(super) fn project(source: Pixmap, settings: &TitlePerspective) -> Result<Pixmap, String> {
    if !settings.enabled || (settings.x == 0. && settings.y == 0. && settings.z == 0.) {
        return Ok(source);
    }
    let (width, height) = (source.width(), source.height());
    let extent = f64::from(width.max(height));
    let projection = Projection::new(settings, extent);
    let (cx, cy) = (f64::from(width) / 2., f64::from(height) / 2.);
    let mut output = Pixmap::new(width, height).ok_or("Cannot allocate perspective title.")?;
    if settings.strength == 0. || (settings.x == 0. && settings.y == 0.) {
        let [a, b, _] = projection.horizontal;
        let [c, d, _] = projection.vertical;
        let transform = Transform::from_row(
            a as f32,
            b as f32,
            c as f32,
            d as f32,
            (cx - a * cx - c * cy) as f32,
            (cy - b * cx - d * cy) as f32,
        );
        output.draw_pixmap(
            0,
            0,
            source.as_ref(),
            &PixmapPaint {
                quality: resvg::tiny_skia::FilterQuality::Bilinear,
                ..Default::default()
            },
            transform,
            None,
        );
        return Ok(output);
    }
    for (index, pixel) in output.data_mut().chunks_exact_mut(4).enumerate() {
        let x = (index % width as usize) as f64 - cx;
        let y = (index / width as usize) as f64 - cy;
        if let Some((u, v)) = projection.source_point(x, y) {
            sample(&source, u + cx, v + cy, pixel);
        }
    }
    Ok(output)
}

fn sample(source: &Pixmap, x: f64, y: f64, output: &mut [u8]) {
    let (left, top) = (x.floor(), y.floor());
    let (right_weight, bottom_weight) = (x - left, y - top);
    let mut values = [0.; 4];
    for (dy, wy) in [(0., 1. - bottom_weight), (1., bottom_weight)] {
        for (dx, wx) in [(0., 1. - right_weight), (1., right_weight)] {
            let (sx, sy) = (left + dx, top + dy);
            if sx >= 0.
                && sy >= 0.
                && sx < f64::from(source.width())
                && sy < f64::from(source.height())
            {
                let index = (sy as usize * source.width() as usize + sx as usize) * 4;
                for (value, channel) in values.iter_mut().zip(&source.data()[index..index + 4]) {
                    *value += f64::from(*channel) * wx * wy;
                }
            }
        }
    }
    for (channel, value) in output.iter_mut().zip(values) {
        *channel = value.round() as u8;
    }
}
