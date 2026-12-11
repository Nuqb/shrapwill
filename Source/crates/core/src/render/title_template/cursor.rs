use crate::CursorAnimation;
use std::sync::Arc;

pub(super) struct Cursor {
    pub program: Arc<CursorAnimation>,
    elapsed: f64,
    phase: f64,
    duration: f64,
}

fn eased(time: f64) -> f64 {
    let (mut lo, mut hi) = (0., 1.);
    for _ in 0..22 {
        let t = (lo + hi) * 0.5;
        let u = 1. - t;
        let x = 3. * u * u * t * 0.35 + 3. * u * t * t * 0.65 + t * t * t;
        if x < time {
            lo = t;
        } else {
            hi = t;
        }
    }
    let t = (lo + hi) * 0.5;
    t * t * (3. - 2. * t)
}

impl Cursor {
    pub fn new(program: Arc<CursorAnimation>, reveal: f64, duration: f64) -> Self {
        let elapsed = (if program.outgoing {
            1. - reveal
        } else {
            reveal
        })
        .clamp(0., 1.);
        let phase = (if program.linear {
            elapsed
        } else {
            eased(elapsed)
        }) * 1.05;
        Self {
            program,
            elapsed,
            phase,
            duration,
        }
    }
    fn rank(&self, index: usize, count: usize) -> usize {
        if self.program.reverse {
            count - 1 - index
        } else {
            index
        }
    }
    pub fn visible(&self, index: usize, count: usize) -> bool {
        let past = self.rank(index, count) < (self.phase * count as f64) as usize;
        past != self.program.outgoing
    }
    pub fn image(&self, index: usize, count: usize, cell: [f64; 4]) -> String {
        let progress = self.phase * count as f64;
        if self.elapsed <= 0. || self.rank(index, count) != progress as usize {
            return String::new();
        }
        let p = &self.program;
        let (fraction, seconds) = if p.per_char {
            (
                progress.fract(),
                self.duration / count as f64 * progress.fract(),
            )
        } else {
            (self.elapsed, self.duration * self.elapsed)
        };
        let frame = if p.loop_media {
            (seconds * 25.) as usize % p.frames.len()
        } else {
            ((fraction * p.frames.len() as f64) as usize).min(p.frames.len() - 1)
        };
        let Some(file) =
            crate::content_pack::active().and_then(|pack| pack.blob_path(&p.frames[frame], "png"))
        else {
            return String::new();
        };
        let [x, baseline, advance, size] = cell;
        let h = size * p.scale;
        let w = h * p.aspect;
        let sign = if p.reverse { -1. } else { 1. };
        let center = x + advance / 2. + size * p.offset * sign;
        let center = if p.outgoing {
            center - sign * (advance + w) / 2.
        } else {
            center
        };
        let file = crate::render::title_svg::escape_xml(&file.to_string_lossy());
        format!("<image xmlns:xlink='http://www.w3.org/1999/xlink' x='{}' y='{}' width='{w}' height='{h}' xlink:href=\"{file}\"/>",center-w/2.,baseline-size*0.35-h/2.)
    }
}
