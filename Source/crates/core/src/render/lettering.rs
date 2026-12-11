use super::title_svg::Design;
use crate::Title;
use serde::Deserialize;
use std::{fmt::Write, sync::LazyLock};

#[derive(Deserialize)]
struct Preset {
    style: String,
    layers: Vec<Layer>,
}

#[derive(Deserialize)]
struct Layer {
    color: String,
    opacity: f64,
    width: f64,
    blur: f64,
    dx: f64,
    dy: f64,
    gradient: Option<Gradient>,
    #[serde(default)]
    reflection: bool,
}

#[derive(Deserialize)]
struct Gradient {
    angle: f64,
    stops: Vec<(f64, String)>,
}

static PRESETS: LazyLock<Vec<Preset>> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../../src/features/inspector/title/lettering.json"
    ))
    .expect("bundled lettering catalog")
});

pub(super) fn render(title: &Title, design: &Design, line: usize, text: &str) -> Option<String> {
    if !title.style.starts_with("lettering-") {
        return None;
    }
    let preset = PRESETS.iter().find(|p| p.style == title.style)?;
    let attrs = design.text_attributes(line);
    let scale = design.font / 100.;
    let mut svg = String::new();
    for (i, layer) in preset.layers.iter().enumerate() {
        let id = format!("letter-{line}-{i}");
        let mut color = if i + 1 == preset.layers.len() {
            title.color.clone()
        } else {
            layer.color.clone()
        };
        let use_preset_fill = i + 1 != preset.layers.len() || title.format.fill.is_none();
        if let Some(gradient) = layer.gradient.as_ref().filter(|_| use_preset_fill) {
            let angle = -gradient.angle;
            let _ = write!(
                svg,
                "<defs><linearGradient id='{id}' gradientTransform='rotate({angle} .5 .5)'>"
            );
            for (pos, stop) in &gradient.stops {
                let _ = write!(svg, "<stop offset='{pos}%' stop-color='{stop}'/>");
            }
            svg.push_str("</linearGradient></defs>");
            color = format!("url(#{id})");
        }
        let filter = if layer.blur > 0. {
            let blur = layer.blur * scale / 2.;
            let _ = write!(svg, "<defs><filter id='{id}-blur' x='-75%' y='-75%' width='250%' height='250%'><feGaussianBlur stdDeviation='{blur}'/></filter></defs>");
            format!(" filter='url(#{id}-blur)'")
        } else {
            String::new()
        };
        let transform = if layer.reflection {
            let baseline = design.baseline(line);
            let height = design.font * 0.28;
            let _ = write!(svg, "<defs><linearGradient id='{id}-fade' gradientUnits='userSpaceOnUse' x1='0' x2='0' y1='{baseline}' y2='{}'><stop stop-color='white'/><stop offset='1' stop-color='black'/></linearGradient><mask id='{id}-mask'><rect x='-100%' width='300%' y='{baseline}' height='{height}' fill='url(#{id}-fade)'/></mask></defs><g mask='url(#{id}-mask)'>",baseline+height);
            format!("translate(0 {}) scale(1 -0.5)", baseline * 1.5)
        } else {
            format!("translate({} {})", layer.dx * scale, layer.dy * scale)
        };
        let paint = if layer.width > 0. {
            format!(
                "fill='none' stroke='{color}' stroke-width='{}' stroke-linejoin='round'",
                layer.width * scale
            )
        } else {
            format!("fill='{color}'")
        };
        let _ = write!(
            svg,
            "<text {attrs} {paint} opacity='{}' transform='{transform}'{filter}>{text}</text>",
            layer.opacity
        );
        if layer.reflection {
            svg.push_str("</g>");
        }
    }
    Some(svg)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::render::title_svg::title_svg;

    #[test]
    fn all_lettering_styles_paint_editable_multiline_text() {
        assert_eq!(PRESETS.len(), 122);
        for preset in PRESETS.iter().skip(1) {
            let mut title = Title::preset(preset.style.clone());
            title.text = "A & B\nSecond line".into();
            let svg = title_svg(&title, 640, 360);
            assert!(!preset.layers.is_empty(), "{}", preset.style);
            assert!(svg.contains("A &amp; B") && svg.contains("Second line"));
            assert!(svg.contains("transform='translate("), "{}", preset.style);
            resvg::usvg::Tree::from_str(&svg, &Default::default()).unwrap();
        }
    }
}
