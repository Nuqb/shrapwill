//! Text formatting a user applies on top of a static title's style.
//!
//! Every field defaults to "follow the style", so older projects and untouched
//! titles render exactly as their style draws them.
use serde::{Deserialize, Serialize};

pub const TEXT_CASES: [&str; 4] = ["", "upper", "lower", "title"];
pub const TEXT_ALIGNMENTS: [&str; 4] = ["", "left", "center", "right"];

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TitleVerticalAnchor {
    #[default]
    Style,
    Top,
    Middle,
    Bottom,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TitleFormat {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill: Option<super::TitleFill>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill_opacity: Option<f64>,
    /// Installed font family; empty follows the style.
    pub font_family: String,
    /// `None` follows the style's weight.
    pub bold: Option<bool>,
    pub italic: bool,
    pub underline: bool,
    /// Extra space between letters in canvas pixels; `None` follows the style.
    pub letter_spacing: Option<f64>,
    /// Line height as a multiple of the font size; `None` uses 1.2.
    pub line_spacing: Option<f64>,
    /// One of [`TEXT_CASES`].
    pub text_case: String,
    /// One of [`TEXT_ALIGNMENTS`]; empty follows the style.
    pub align: String,
    /// First baseline as a fraction of the frame height; `None` follows the style.
    pub vertical: Option<f64>,
    pub vertical_anchor: TitleVerticalAnchor,
    pub background: TitleBackground,
    pub outline: TitleOutline,
    pub shadow: TitleShadow,
    pub glow: TitleGlow,
    pub path: TitlePath,
    pub perspective: TitlePerspective,
}

impl TitleFormat {
    pub fn is_default(&self) -> bool {
        self == &Self::default()
    }

    pub(crate) fn validate(&self) -> Result<(), String> {
        let family_ok = self.font_family.chars().count() <= 80
            && !self
                .font_family
                .chars()
                .any(|c| c.is_control() || "<>&'\"".contains(c));
        let numbers_ok = optional_in(self.letter_spacing, -20.0..=100.)
            && optional_in(self.line_spacing, 0.6..=4.)
            && optional_in(self.vertical, 0.05..=0.98);
        if !family_ok
            || !numbers_ok
            || !TEXT_CASES.contains(&self.text_case.as_str())
            || !TEXT_ALIGNMENTS.contains(&self.align.as_str())
        {
            return Err("Invalid title formatting.".into());
        }
        check(optional_in(self.fill_opacity, 0.0..=1.), "fill opacity")?;
        if let Some(fill) = &self.fill {
            fill.validate()?;
        }
        self.background.validate()?;
        self.outline.validate()?;
        self.shadow.validate()?;
        self.glow.validate()?;
        self.path.validate()?;
        self.perspective.validate()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TitleBackground {
    pub enabled: bool,
    pub color: String,
    pub opacity: f64,
    /// Corner radius in canvas pixels.
    pub radius: f64,
    /// Extra padding around the title in canvas pixels.
    pub spread: f64,
}

impl Default for TitleBackground {
    fn default() -> Self {
        Self {
            enabled: false,
            color: "#000000".into(),
            opacity: 0.6,
            radius: 8.,
            spread: 0.,
        }
    }
}

impl TitleBackground {
    fn validate(&self) -> Result<(), String> {
        check(
            is_hex_color(&self.color)
                && in_range(self.opacity, 0.0..=1.)
                && in_range(self.radius, 0.0..=100.)
                && in_range(self.spread, 0.0..=100.),
            "background",
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TitleOutline {
    pub enabled: bool,
    pub color: String,
    /// Outward border width in canvas pixels.
    pub width: f64,
    pub opacity: f64,
    pub blur: f64,
}

impl Default for TitleOutline {
    fn default() -> Self {
        Self {
            enabled: false,
            color: "#000000".into(),
            width: 4.,
            opacity: 1.,
            blur: 0.,
        }
    }
}

impl TitleOutline {
    fn validate(&self) -> Result<(), String> {
        check(
            is_hex_color(&self.color)
                && in_range(self.width, 0.0..=40.)
                && in_range(self.opacity, 0.0..=1.)
                && in_range(self.blur, 0.0..=60.),
            "outline",
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TitleGlow {
    pub enabled: bool,
    pub color: String,
    pub intensity: f64,
    pub range: f64,
}

impl Default for TitleGlow {
    fn default() -> Self {
        Self {
            enabled: false,
            color: "#ffffff".into(),
            intensity: 0.5,
            range: 25.,
        }
    }
}

impl TitleGlow {
    fn validate(&self) -> Result<(), String> {
        check(
            is_hex_color(&self.color)
                && in_range(self.intensity, 0.0..=1.)
                && in_range(self.range, 0.0..=100.),
            "glow",
        )
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TitlePathKind {
    #[default]
    Straight,
    ArchUp,
    ArchDown,
    Circle,
    Wave,
    Bezier,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TitlePath {
    pub kind: TitlePathKind,
    pub strength: f64,
    pub offset: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TitlePerspective {
    pub enabled: bool,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub strength: f64,
    pub blur: f64,
}

impl TitlePerspective {
    fn validate(&self) -> Result<(), String> {
        check(
            in_range(self.x, -85.0..=85.)
                && in_range(self.y, -85.0..=85.)
                && in_range(self.z, -180.0..=180.)
                && in_range(self.strength, 0.0..=100.)
                && in_range(self.blur, 0.0..=60.),
            "perspective",
        )
    }
}

impl Default for TitlePath {
    fn default() -> Self {
        Self {
            kind: TitlePathKind::Straight,
            strength: 50.,
            offset: 50.,
        }
    }
}

impl TitlePath {
    fn validate(&self) -> Result<(), String> {
        check(
            in_range(self.strength, 0.0..=100.) && in_range(self.offset, 0.0..=100.),
            "path",
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TitleShadow {
    pub enabled: bool,
    pub color: String,
    pub opacity: f64,
    /// Blur radius in canvas pixels.
    pub blur: f64,
    /// Offset from the text in canvas pixels.
    pub distance: f64,
    /// Direction of the offset in degrees, clockwise from the right.
    pub angle: f64,
}

impl Default for TitleShadow {
    fn default() -> Self {
        Self {
            enabled: false,
            color: "#000000".into(),
            opacity: 0.6,
            blur: 6.,
            distance: 6.,
            angle: 45.,
        }
    }
}

impl TitleShadow {
    fn validate(&self) -> Result<(), String> {
        check(
            is_hex_color(&self.color)
                && in_range(self.opacity, 0.0..=1.)
                && in_range(self.blur, 0.0..=60.)
                && in_range(self.distance, 0.0..=100.)
                && in_range(self.angle, -360.0..=360.),
            "shadow",
        )
    }
}

pub(crate) fn is_hex_color(value: &str) -> bool {
    value.len() == 7 && value.starts_with('#') && value[1..].chars().all(|c| c.is_ascii_hexdigit())
}

fn in_range(value: f64, range: std::ops::RangeInclusive<f64>) -> bool {
    value.is_finite() && range.contains(&value)
}

fn optional_in(value: Option<f64>, range: std::ops::RangeInclusive<f64>) -> bool {
    value.is_none_or(|value| in_range(value, range))
}

fn check(ok: bool, part: &str) -> Result<(), String> {
    if ok {
        Ok(())
    } else {
        Err(format!("Invalid title {part}."))
    }
}
