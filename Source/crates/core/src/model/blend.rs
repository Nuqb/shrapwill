//! Layer blend modes. Formulas are per channel with `s` the layer and `d` what is
//! below it, both 0..1; the result is then composited with the layer's alpha.
//! The preview implements the same formulas in `features/preview/blend.ts`.

/// Blend mode IDs in menu order. An empty string means Normal.
pub const BLEND_MODES: [&str; 20] = [
    "normal",
    "darken",
    "multiply",
    "color_burn",
    "linear_burn",
    "lighten",
    "screen",
    "color_dodge",
    "linear_dodge",
    "overlay",
    "soft_light",
    "hard_light",
    "vivid_light",
    "linear_light",
    "pin_light",
    "hard_mix",
    "difference",
    "exclusion",
    "subtract",
    "divide",
];

/// True for Normal (including the empty default) and unknown modes are rejected elsewhere.
pub fn is_normal(mode: &str) -> bool {
    mode.is_empty() || mode == "normal"
}
pub fn valid(mode: &str) -> bool {
    mode.is_empty() || BLEND_MODES.contains(&mode)
}
