//! Per-property keyframes for picture settings. Times are clip-local seconds;
//! values use the same units as the static property (pixels, scale factor,
//! degrees, 0..1 opacity). A property with keys ignores its static value.
//! The preview evaluates keys with the same rules in `features/preview/keyframes.ts`.
use serde::{Deserialize, Serialize};

pub mod easing;

pub const MAX_KEYS: usize = 1_000;
/// Keyable properties, by their `Properties` field name in the editor.
pub const KEYED: [&str; 17] = [
    "x",
    "y",
    "scale",
    "scaleY",
    "anchorX",
    "anchorY",
    "rotation",
    "cornerRadius",
    "motionBlur",
    "shutterPhase",
    "shutterSamples",
    "opacity",
    "effectSpeed",
    "effectPower",
    "effectGradual",
    "effectStrength",
    "gainDb",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PropertyKeyframe {
    pub at: f64,
    pub value: f64,
    /// Curve toward the next key: empty (linear), a preset name from [`easing`]
    /// (`ease`, `hold`, `backOut`, ...) or `custom` for a drawn curve.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub ease: String,
    /// Handles of a drawn curve (`ease` = `custom`): x1, y1, x2, y2 as in CSS `cubic-bezier`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub curve: Option<[f64; 4]>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Keyframes {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub x: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub y: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub scale: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub scale_y: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub anchor_x: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub anchor_y: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub rotation: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub corner_radius: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub motion_blur: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub shutter_phase: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub shutter_samples: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub opacity: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub effect_speed: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub effect_power: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub effect_gradual: Vec<PropertyKeyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub effect_strength: Vec<PropertyKeyframe>,
    /// Clip volume in dB.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub gain_db: Vec<PropertyKeyframe>,
}

/// Progress from `key` toward the next key, `u` in 0..1.
pub fn eased(key: &PropertyKeyframe, u: f64) -> f64 {
    easing::progress(&key.ease, key.curve, u)
}

/// The value of a key list at clip-local `seconds`; `None` without keys.
pub fn value_at(keys: &[PropertyKeyframe], seconds: f64) -> Option<f64> {
    let first = keys.first()?;
    if seconds <= first.at {
        return Some(first.value);
    }
    for pair in keys.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        if seconds <= b.at {
            let span = (b.at - a.at).max(1e-9);
            return Some(a.value + (b.value - a.value) * eased(a, (seconds - a.at) / span));
        }
    }
    keys.last().map(|k| k.value)
}

impl Keyframes {
    pub fn lists(&self) -> [(&'static str, &Vec<PropertyKeyframe>); KEYED.len()] {
        [
            ("x", &self.x),
            ("y", &self.y),
            ("scale", &self.scale),
            ("scaleY", &self.scale_y),
            ("anchorX", &self.anchor_x),
            ("anchorY", &self.anchor_y),
            ("rotation", &self.rotation),
            ("cornerRadius", &self.corner_radius),
            ("motionBlur", &self.motion_blur),
            ("shutterPhase", &self.shutter_phase),
            ("shutterSamples", &self.shutter_samples),
            ("opacity", &self.opacity),
            ("effectSpeed", &self.effect_speed),
            ("effectPower", &self.effect_power),
            ("effectGradual", &self.effect_gradual),
            ("effectStrength", &self.effect_strength),
            ("gainDb", &self.gain_db),
        ]
    }
    fn lists_mut(&mut self) -> [&mut Vec<PropertyKeyframe>; KEYED.len()] {
        [
            &mut self.x,
            &mut self.y,
            &mut self.scale,
            &mut self.scale_y,
            &mut self.anchor_x,
            &mut self.anchor_y,
            &mut self.rotation,
            &mut self.corner_radius,
            &mut self.motion_blur,
            &mut self.shutter_phase,
            &mut self.shutter_samples,
            &mut self.opacity,
            &mut self.effect_speed,
            &mut self.effect_power,
            &mut self.effect_gradual,
            &mut self.effect_strength,
            &mut self.gain_db,
        ]
    }
    /// True when any picture property (not volume) is keyed.
    pub fn has_picture_keys(&self) -> bool {
        self.lists().iter().any(|(name, keys)| {
            !matches!(
                *name,
                "gainDb" | "effectSpeed" | "effectPower" | "effectGradual" | "effectStrength"
            ) && !keys.is_empty()
        })
    }
    pub fn is_empty(&self) -> bool {
        self.lists().iter().all(|(_, keys)| keys.is_empty())
    }
    pub fn get(&self, property: &str) -> &[PropertyKeyframe] {
        self.lists()
            .into_iter()
            .find(|(name, _)| *name == property)
            .map_or(&[], |(_, keys)| keys.as_slice())
    }
    /// Moves every key by `seconds` earlier, as when a clip's start is trimmed or split.
    pub fn shift(&mut self, seconds: f64) {
        for keys in self.lists_mut() {
            for key in keys.iter_mut() {
                key.at -= seconds;
            }
        }
    }
    pub fn valid(&self) -> bool {
        self.lists().iter().all(|(name, keys)| {
            keys.len() <= MAX_KEYS
                && keys.windows(2).all(|w| w[0].at < w[1].at)
                && keys.iter().all(|k| {
                    k.at.is_finite()
                        && k.value.is_finite()
                        && easing::is_valid(&k.ease, k.curve)
                        && match *name {
                            "shutterPhase" => (-360.0..=360.).contains(&k.value),
                            "shutterSamples" => {
                                (2.0..=32.).contains(&k.value) && k.value.fract() == 0.
                            }
                            "motionBlur" | "opacity" | "effectStrength" => {
                                (0.0..=1.).contains(&k.value)
                            }
                            "effectSpeed" | "effectPower" | "effectGradual" => {
                                (0.0..=100.).contains(&k.value)
                            }
                            "gainDb" => (-60.0..=24.).contains(&k.value),
                            "scale" => k.value > 0. && k.value <= 50.,
                            "scaleY" => (0.0001..=5000.).contains(&k.value),
                            "cornerRadius" => (0.0..=0.5).contains(&k.value),
                            _ => k.value.abs() <= 100_000.,
                        }
                })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn key(at: f64, value: f64, ease: &str) -> PropertyKeyframe {
        PropertyKeyframe {
            at,
            value,
            ease: ease.into(),
            curve: None,
        }
    }
    #[test]
    fn values_interpolate_linear_eased_and_held_and_clamp_outside() {
        let keys = [
            key(1., 0., ""),
            key(2., 10., "ease"),
            key(3., 20., "hold"),
            key(4., 0., ""),
        ];
        assert_eq!(value_at(&keys, 0.), Some(0.));
        assert_eq!(value_at(&keys, 1.5), Some(5.));
        assert_eq!(value_at(&keys, 2.5), Some(15.));
        assert!((value_at(&keys, 2.25).unwrap() - 11.5625).abs() < 1e-9);
        assert_eq!(value_at(&keys, 3.9), Some(20.));
        assert_eq!(value_at(&keys, 9.), Some(0.));
        assert_eq!(value_at(&[], 1.), None);
    }
    #[test]
    fn validation_requires_ordered_keys_and_sane_values() {
        let mut k = Keyframes {
            opacity: vec![key(0., 0.5, ""), key(1., 1., "")],
            ..Default::default()
        };
        assert!(k.valid());
        k.opacity[1].value = 2.;
        assert!(!k.valid());
        k.opacity = vec![key(1., 0.5, ""), key(1., 1., "")];
        assert!(!k.valid());
    }
}
