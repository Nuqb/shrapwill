//! Layered, animated title templates stored inside a title clip.
//!
//! Coordinates are template-canvas pixels with the origin at the top-left and y pointing down.
//! Times are seconds on the template timeline. Media and fonts are referenced only by content
//! hash, so a template stays portable and never embeds external content.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const TEMPLATE_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TitleTemplate {
    pub version: u32,
    pub canvas: TemplateCanvas,
    /// Natural template length in seconds.
    pub duration: f64,
    /// Template time used for still thumbnails and the static poster image.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub poster_time: Option<f64>,
    pub layers: Vec<TemplateLayer>,
    #[serde(default)]
    pub slots: Vec<TextSlot>,
    #[serde(default)]
    pub fonts: Vec<TemplateFont>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateCanvas {
    pub width: u32,
    pub height: u32,
    pub fps: f64,
}

/// A content-addressed blob in the external content pack.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct BlobRef {
    pub sha256: String,
    pub ext: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateFont {
    pub family: String,
    #[serde(default)]
    pub style: String,
    #[serde(default = "default_weight")]
    pub weight: u16,
    pub sha256: String,
    pub ext: String,
}
fn default_weight() -> u16 {
    400
}

/// A user-editable piece of text. Text layers display the slot text when they name a slot.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextSlot {
    pub id: String,
    pub label: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TemplateLayer {
    Text(TextLayer),
    Media(MediaLayer),
    Shape(ShapeLayer),
}

impl TemplateLayer {
    pub fn common(&self) -> &LayerCommon {
        match self {
            Self::Text(layer) => &layer.common,
            Self::Media(layer) => &layer.common,
            Self::Shape(layer) => &layer.common,
        }
    }
}

/// Timing, placement, animation, and compositing shared by every layer kind.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LayerCommon {
    #[serde(default)]
    pub id: String,
    /// Visible on the template timeline for `start <= t < end`.
    pub start: f64,
    pub end: f64,
    #[serde(default)]
    pub transform: LayerTransform,
    #[serde(default)]
    pub keyframes: LayerKeyframes,
    #[serde(default)]
    pub blend: BlendMode,
    /// Effects named by Shrapwill effect kind; resolved by the effect catalog.
    #[serde(default)]
    pub effects: Vec<TemplateEffect>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct LayerTransform {
    /// Anchor position as a fraction of the canvas (0.5, 0.5 is the center).
    pub x: f64,
    pub y: f64,
    pub scale_x: f64,
    pub scale_y: f64,
    /// Clockwise degrees.
    pub rotation: f64,
    pub opacity: f64,
}
impl Default for LayerTransform {
    fn default() -> Self {
        Self {
            x: 0.5,
            y: 0.5,
            scale_x: 1.,
            scale_y: 1.,
            rotation: 0.,
            opacity: 1.,
        }
    }
}

/// Animated overrides for the matching `LayerTransform` channel.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct LayerKeyframes {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub x: Vec<Keyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub y: Vec<Keyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub scale_x: Vec<Keyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub scale_y: Vec<Keyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub rotation: Vec<Keyframe>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub opacity: Vec<Keyframe>,
}
impl LayerKeyframes {
    pub fn channels(&self) -> [&[Keyframe]; 6] {
        [
            &self.x,
            &self.y,
            &self.scale_x,
            &self.scale_y,
            &self.rotation,
            &self.opacity,
        ]
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Keyframe {
    pub time: f64,
    pub value: f64,
    /// Interpolation toward the next keyframe.
    #[serde(default)]
    pub interpolation: Interpolation,
    /// Incoming slope in value units per second (bezier only).
    #[serde(default)]
    pub in_slope: f64,
    /// Outgoing slope in value units per second (bezier only).
    #[serde(default)]
    pub out_slope: f64,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Interpolation {
    #[default]
    Linear,
    Hold,
    Bezier,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum BlendMode {
    #[default]
    Normal,
    Screen,
    Add,
    Multiply,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateEffect {
    pub kind: String,
    #[serde(default)]
    pub params: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextLayer {
    #[serde(flatten)]
    pub common: LayerCommon,
    pub runs: Vec<TextRun>,
    #[serde(default)]
    pub layout: TextLayout,
    /// Editable slot whose text replaces the run text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub in_anim: Option<TextAnimation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub out_anim: Option<TextAnimation>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextAnimation {
    /// Per-character animator id, for example `MG_2d_09`.
    pub id: String,
    pub duration: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TextLayout {
    pub align: TextAlign,
    /// Extra pixels between characters.
    pub char_spacing: f64,
    /// Extra pixels between lines.
    pub line_spacing: f64,
}
impl Default for TextLayout {
    fn default() -> Self {
        Self {
            align: TextAlign::Center,
            char_spacing: 0.,
            line_spacing: 0.,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TextAlign {
    Left,
    #[default]
    Center,
    Right,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextRun {
    pub text: String,
    pub font_family: String,
    #[serde(default = "default_weight")]
    pub font_weight: u16,
    #[serde(default)]
    pub italic: bool,
    /// Font size in template-canvas pixels.
    pub font_size: f64,
    pub color: String,
    /// Opacity of the whole run: fill, border, shadow and glow.
    #[serde(default = "one")]
    pub opacity: f64,
    /// Extra opacity of the face only; 0 draws hollow text (border without fill).
    #[serde(default = "one", skip_serializing_if = "is_one")]
    pub fill_opacity: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gradient: Option<Gradient>,
    /// Image fill of the face; it replaces the color and gradient when installed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub texture: Option<TextTexture>,
    /// Gaussian blur radius of the face in template pixels.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub blur: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub border: Option<TextBorder>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shadow: Option<TextShadow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glow: Option<TextGlow>,
}
fn one() -> f64 {
    1.
}
fn is_one(value: &f64) -> bool {
    *value == 1.
}
fn is_zero(value: &f64) -> bool {
    *value == 0.
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextTexture {
    pub image: BlobRef,
    #[serde(default)]
    pub fill: TextureFill,
    /// Native image size in template pixels, used when tiling.
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TextureFill {
    /// Stretched over the text's box.
    #[default]
    Stretch,
    /// Repeated at its native size from the text box's corner.
    Tile,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Gradient {
    /// Degrees; 0 runs left to right, 90 runs top to bottom.
    pub angle: f64,
    pub stops: Vec<GradientStop>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GradientStop {
    /// 0..1 along the gradient.
    pub offset: f64,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextBorder {
    pub color: String,
    /// Outward width in template pixels.
    pub width: f64,
    #[serde(default = "one")]
    pub opacity: f64,
    /// Gaussian blur radius of a text border in template pixels.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub blur: f64,
    /// Gradient stroke of a text border; it replaces the color.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gradient: Option<Gradient>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextShadow {
    pub color: String,
    #[serde(default = "one")]
    pub opacity: f64,
    pub blur: f64,
    pub dx: f64,
    pub dy: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextGlow {
    pub color: String,
    pub radius: f64,
    #[serde(default = "one")]
    pub opacity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaLayer {
    #[serde(flatten)]
    pub common: LayerCommon,
    pub video: BlobRef,
    /// Matte whose brightest channel is the coverage: white or pure green is opaque.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alpha: Option<BlobRef>,
    /// Native pixel size, used to fit the media inside the canvas.
    pub width: u32,
    pub height: u32,
    /// Source seconds shown at the layer start.
    #[serde(default)]
    pub source_in: f64,
    /// Restart the source when it ends instead of holding its final frame.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub r#loop: bool,
    /// Source length in seconds; 0 means unknown.
    #[serde(default)]
    pub source_duration: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ShapeLayer {
    #[serde(flatten)]
    pub common: LayerCommon,
    pub shape: ShapeKind,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub corner_radius: f64,
    pub fill: String,
    #[serde(default = "one")]
    pub fill_opacity: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke: Option<TextBorder>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ShapeKind {
    Rect,
    Ellipse,
}

impl TitleTemplate {
    pub fn slot_text(&self, id: &str) -> Option<&str> {
        self.slots
            .iter()
            .find(|slot| slot.id == id)
            .map(|slot| slot.text.as_str())
    }
    /// The plain text a text layer currently displays.
    pub fn layer_text(&self, layer: &TextLayer) -> String {
        match layer.slot.as_deref().and_then(|id| self.slot_text(id)) {
            Some(text) => text.to_string(),
            None => layer.runs.iter().map(|run| run.text.as_str()).collect(),
        }
    }
    pub fn blobs(&self) -> Vec<BlobRef> {
        let mut blobs: Vec<_> = self
            .fonts
            .iter()
            .map(|font| BlobRef {
                sha256: font.sha256.clone(),
                ext: font.ext.clone(),
            })
            .collect();
        for layer in &self.layers {
            match layer {
                TemplateLayer::Media(media) => {
                    blobs.push(media.video.clone());
                    blobs.extend(media.alpha.clone());
                }
                TemplateLayer::Text(text) => {
                    let textures = text.runs.iter().filter_map(|run| run.texture.as_ref());
                    for texture in textures {
                        if !blobs.contains(&texture.image) {
                            blobs.push(texture.image.clone());
                        }
                    }
                }
                TemplateLayer::Shape(_) => {}
            }
        }
        blobs
    }
}

/// A small two-layer template (a bar and an editable headline) shared by tests.
#[cfg(test)]
pub(crate) fn sample_template() -> TitleTemplate {
    let common = |start: f64, end: f64| LayerCommon {
        id: String::new(),
        start,
        end,
        transform: LayerTransform::default(),
        keyframes: LayerKeyframes::default(),
        blend: BlendMode::Normal,
        effects: vec![],
    };
    let run = TextRun {
        text: "HELLO".into(),
        font_family: "Segoe UI".into(),
        font_weight: 700,
        italic: false,
        font_size: 40.,
        color: "#ffffff".into(),
        opacity: 1.,
        fill_opacity: 1.,
        gradient: None,
        texture: None,
        blur: 0.,
        border: None,
        shadow: None,
        glow: None,
    };
    TitleTemplate {
        version: TEMPLATE_VERSION,
        canvas: TemplateCanvas {
            width: 320,
            height: 180,
            fps: 25.,
        },
        duration: 4.,
        poster_time: None,
        layers: vec![
            TemplateLayer::Shape(ShapeLayer {
                common: common(0., 4.),
                shape: ShapeKind::Rect,
                width: 320.,
                height: 60.,
                corner_radius: 0.,
                fill: "#ff0000".into(),
                fill_opacity: 1.,
                stroke: None,
            }),
            TemplateLayer::Text(TextLayer {
                common: common(0., 4.),
                runs: vec![run],
                layout: TextLayout::default(),
                slot: Some("headline".into()),
                in_anim: None,
                out_anim: None,
            }),
        ],
        slots: vec![TextSlot {
            id: "headline".into(),
            label: "Headline".into(),
            text: "HELLO".into(),
        }],
        fonts: vec![],
    }
}
