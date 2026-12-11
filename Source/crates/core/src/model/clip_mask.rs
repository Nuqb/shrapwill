//! Frame-anchored clip masks, such as split-screen cells.
//!
//! A mask is a list of keys in clip-local seconds. Each key holds filled polygons
//! in frame-normalized coordinates (0..1 across the project frame, y down) and an
//! opacity. Between keys with the same polygon structure, vertices and opacity
//! interpolate linearly; otherwise the earlier key holds. Before the first key and
//! after the last, the nearest key holds. Polygons use the nonzero fill rule.
//! The preview evaluates masks with the same rules in `features/preview/clipMask.ts`.
use serde::{Deserialize, Serialize};
use std::borrow::Cow;

pub const MAX_KEYS: usize = 2_000;
pub const MAX_PATHS: usize = 24;
pub const MAX_POINTS: usize = 512;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MaskKey {
    /// Clip-local time in seconds.
    pub at: f64,
    #[serde(default = "full")]
    pub opacity: f64,
    pub paths: Vec<Vec<[f64; 2]>>,
}
fn full() -> f64 {
    1.
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ClipMask {
    pub keys: Vec<MaskKey>,
}

/// A mask evaluated at one moment.
#[derive(Debug, Clone, PartialEq)]
pub struct MaskShape<'a> {
    pub opacity: f64,
    pub paths: Cow<'a, [Vec<[f64; 2]>]>,
}

fn same_structure(a: &MaskKey, b: &MaskKey) -> bool {
    a.paths.len() == b.paths.len()
        && a.paths
            .iter()
            .zip(&b.paths)
            .all(|(x, y)| x.len() == y.len())
}

/// Linear blend of two keys with the same polygon structure.
fn interpolate<'a>(a: &MaskKey, b: &MaskKey, t: f64) -> MaskShape<'a> {
    let mix = |x: f64, y: f64| x + (y - x) * t;
    let paths = a
        .paths
        .iter()
        .zip(&b.paths)
        .map(|(pa, pb)| {
            pa.iter()
                .zip(pb)
                .map(|(u, v)| [mix(u[0], v[0]), mix(u[1], v[1])])
                .collect()
        })
        .collect();
    MaskShape {
        opacity: mix(a.opacity, b.opacity),
        paths: Cow::Owned(paths),
    }
}

impl ClipMask {
    /// The mask at `seconds` after the clip starts.
    pub fn at(&self, seconds: f64) -> MaskShape<'_> {
        fn hold(key: &MaskKey) -> MaskShape<'_> {
            MaskShape {
                opacity: key.opacity,
                paths: Cow::Borrowed(key.paths.as_slice()),
            }
        }
        let (Some(first), Some(last)) = (self.keys.first(), self.keys.last()) else {
            return MaskShape {
                opacity: 0.,
                paths: Cow::Owned(vec![]),
            };
        };
        if seconds <= first.at {
            return hold(first);
        }
        if seconds >= last.at {
            return hold(last);
        }
        let next = self.keys.partition_point(|k| k.at <= seconds);
        let (a, b) = (&self.keys[next - 1], &self.keys[next]);
        if !same_structure(a, b) || b.at <= a.at {
            return hold(a);
        }
        interpolate(a, b, (seconds - a.at) / (b.at - a.at))
    }

    pub fn is_animated(&self) -> bool {
        self.keys.len() > 1
    }

    /// Keeps the visible animation in place when `seconds` are removed from the
    /// clip's front, as when splitting or trimming its left edge.
    pub fn shift(&mut self, seconds: f64) {
        for key in &mut self.keys {
            key.at -= seconds;
        }
    }

    /// The union of every key's polygons, limited to the frame, as
    /// `[left, top, right, bottom]`; `None` when nothing is inside the frame.
    pub fn bounds(&self) -> Option<[f64; 4]> {
        let mut b = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
        for point in self
            .keys
            .iter()
            .filter(|k| k.opacity > 0.)
            .flat_map(|k| k.paths.iter().flatten())
        {
            let [x, y] = point.map(|v| v.clamp(0., 1.));
            b = [b[0].min(x), b[1].min(y), b[2].max(x), b[3].max(y)];
        }
        (b[2] - b[0] > 1e-4 && b[3] - b[1] > 1e-4).then_some(b)
    }

    pub fn validate(&self) -> Result<(), String> {
        let invalid = || Err("A clip mask is invalid.".to_string());
        if self.keys.is_empty() || self.keys.len() > MAX_KEYS {
            return invalid();
        }
        let mut previous = f64::MIN;
        for key in &self.keys {
            let points_ok = key
                .paths
                .iter()
                .flatten()
                .flatten()
                .all(|v| v.is_finite() && v.abs() <= 100.);
            if !key.at.is_finite()
                || key.at < previous
                || !(0. ..=1.).contains(&key.opacity)
                || key.paths.len() > MAX_PATHS
                || key.paths.iter().any(|p| p.len() > MAX_POINTS)
                || !points_ok
            {
                return invalid();
            }
            previous = key.at;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn key(at: f64, opacity: f64, x: f64) -> MaskKey {
        MaskKey {
            at,
            opacity,
            paths: vec![vec![[x, 0.], [x + 0.5, 0.], [x + 0.5, 1.]]],
        }
    }
    #[test]
    fn interpolates_matching_keys_and_holds_outside_them() {
        let mask = ClipMask {
            keys: vec![key(1., 0., 0.), key(2., 1., 0.4)],
        };
        assert_eq!(mask.at(0.).paths[0][0], [0., 0.]);
        let middle = mask.at(1.5);
        assert!((middle.opacity - 0.5).abs() < 1e-9);
        assert!((middle.paths[0][0][0] - 0.2).abs() < 1e-9);
        assert_eq!(mask.at(9.).paths[0][0], [0.4, 0.]);
    }
    #[test]
    fn holds_the_earlier_key_when_structure_changes() {
        let mut changed = key(2., 1., 0.4);
        changed.paths[0].push([0., 1.]);
        let mask = ClipMask {
            keys: vec![key(1., 1., 0.), changed],
        };
        assert_eq!(mask.at(1.9).paths[0].len(), 3);
        assert_eq!(mask.at(2.).paths[0].len(), 4);
    }
    #[test]
    fn bounds_cover_visible_keys_inside_the_frame() {
        let mask = ClipMask {
            keys: vec![key(0., 0., -0.8), key(1., 1., 0.25)],
        };
        assert_eq!(mask.bounds(), Some([0.25, 0., 0.75, 1.]));
        let mut shifted = mask.clone();
        shifted.shift(0.5);
        assert_eq!(shifted.keys[1].at, 0.5);
    }
    #[test]
    fn rejects_unordered_or_oversized_masks() {
        assert!(ClipMask { keys: vec![] }.validate().is_err());
        let unordered = ClipMask {
            keys: vec![key(1., 1., 0.), key(0., 1., 0.)],
        };
        assert!(unordered.validate().is_err());
        assert!(ClipMask {
            keys: vec![key(0., 1., f64::NAN)]
        }
        .validate()
        .is_err());
        assert!(ClipMask {
            keys: vec![key(0., 1., 0.)]
        }
        .validate()
        .is_ok());
    }
}
