//! Text paint: the stacked drawing passes (shadow, glow, border, then face) and the
//! gradients, textures and blur filters they reference.
//!
//! Blur filters apply to a whole pass, so a layer uses the first run's face and border blur.
use super::text::Layout;
use crate::model::{Gradient, TextLayer, TextRun, TextureFill};
use crate::render::title_svg::escape_xml;
use std::fmt::Write;

/// One drawing pass of the stacked text paint.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Pass {
    Shadow,
    Glow,
    Border,
    Fill,
}

pub(super) fn passes(layer: &TextLayer) -> Vec<Pass> {
    let runs = &layer.runs;
    let mut passes = vec![];
    if runs.iter().any(|r| r.shadow.is_some()) {
        passes.push(Pass::Shadow);
    }
    if runs.iter().any(|r| r.glow.is_some()) {
        passes.push(Pass::Glow);
    }
    if runs
        .iter()
        .any(|r| r.border.as_ref().is_some_and(|b| b.width > 0.))
    {
        passes.push(Pass::Border);
    }
    passes.push(Pass::Fill);
    passes
}

fn face_blur(layer: &TextLayer) -> Option<f64> {
    layer.runs.iter().map(|r| r.blur).find(|blur| *blur > 0.)
}

fn border_blur(layer: &TextLayer) -> Option<f64> {
    layer
        .runs
        .iter()
        .filter_map(|r| r.border.as_ref().filter(|b| b.width > 0.))
        .map(|b| b.blur)
        .find(|blur| *blur > 0.)
}

/// Attributes on the `<text>` element of a pass: the shared filter and shadow offset.
pub(super) fn pass_element(layer: &TextLayer, pass: Pass) -> String {
    match pass {
        Pass::Shadow => layer
            .runs
            .iter()
            .find_map(|r| r.shadow.as_ref())
            .map(|s| {
                format!(
                    "transform='translate({} {})' filter='url(#tt-shadow)'",
                    s.dx, s.dy
                )
            })
            .unwrap_or_default(),
        Pass::Glow => "filter='url(#tt-glow)'".into(),
        Pass::Border if border_blur(layer).is_some() => "filter='url(#tt-border-blur)'".into(),
        Pass::Fill if face_blur(layer).is_some() => "filter='url(#tt-face-blur)'".into(),
        _ => String::new(),
    }
}

/// Paint attributes of one run in a pass. Shadow and glow follow the drawn shape, so hollow
/// text casts only its border's outline. `layout` says which runs have an installed texture.
pub(super) fn run_paint(run: &TextRun, index: usize, pass: Pass, layout: &Layout) -> String {
    const NONE: &str = "fill='none' stroke='none'";
    let border = run.border.as_ref().filter(|b| b.width > 0.);
    let face = run.fill_opacity.clamp(0., 1.);
    match pass {
        Pass::Shadow => run.shadow.as_ref().map_or(NONE.into(), |s| {
            let width = border.map_or(0., |b| b.width * 2.);
            let opacity = s.opacity * run.opacity;
            format!("fill='{0}' stroke='{0}' stroke-width='{width}' fill-opacity='{1}' stroke-opacity='{opacity}'", s.color, opacity * face)
        }),
        Pass::Glow => run.glow.as_ref().map_or(NONE.into(), |g| {
            format!("fill='{0}' stroke='{0}' stroke-width='{1}' fill-opacity='{2}' stroke-opacity='{3}'", g.color, g.radius * 0.5, g.opacity * face, g.opacity)
        }),
        Pass::Border => border.map_or(NONE.into(), |b| {
            let stroke = match b.gradient {
                Some(_) => format!("url(#tt-border-gradient-{index})"),
                None => b.color.clone(),
            };
            format!("fill='none' stroke='{stroke}' stroke-width='{}' stroke-opacity='{}' stroke-linejoin='round'", b.width * 2., b.opacity * run.opacity)
        }),
        Pass::Fill => {
            let textured = layout.textures.get(index).is_some_and(Option::is_some);
            let fill = match (&run.gradient, textured) {
                (_, true) => format!("url(#tt-texture-{index})"),
                (Some(_), false) => format!("url(#tt-gradient-{index})"),
                (None, false) => run.color.clone(),
            };
            format!(
                "fill='{fill}' fill-opacity='{}' stroke='none'",
                run.opacity * face
            )
        }
    }
}

fn gradient_def(id: &str, gradient: &Gradient, bbox: [f64; 4]) -> String {
    let [x, y, w, h] = bbox;
    let (cx, cy) = (x + w / 2., y + h / 2.);
    let angle = gradient.angle.to_radians();
    let (dx, dy) = (angle.cos() * w / 2., angle.sin() * h / 2.);
    let mut def = format!(
        "<linearGradient id='{id}' gradientUnits='userSpaceOnUse' x1='{}' y1='{}' x2='{}' y2='{}'>",
        cx - dx,
        cy - dy,
        cx + dx,
        cy + dy
    );
    for stop in &gradient.stops {
        let _ = write!(
            def,
            "<stop offset='{}' stop-color='{}'/>",
            stop.offset, stop.color
        );
    }
    def.push_str("</linearGradient>");
    def
}

/// An image pattern over the text box: stretched to it, or tiled at the image's size.
fn texture_def(index: usize, run: &TextRun, href: &str, bbox: [f64; 4]) -> String {
    let [x, y, w, h] = bbox;
    let Some(texture) = &run.texture else {
        return String::new();
    };
    let (tw, th) = match texture.fill {
        TextureFill::Stretch => (w.max(1.), h.max(1.)),
        TextureFill::Tile => (texture.width as f64, texture.height as f64),
    };
    format!(
        "<pattern id='tt-texture-{index}' patternUnits='userSpaceOnUse' x='{x}' y='{y}' width='{tw}' height='{th}'><image href='{}' x='0' y='0' width='{tw}' height='{th}' preserveAspectRatio='none'/></pattern>",
        escape_xml(href)
    )
}

fn blur_def(id: &str, deviation: f64) -> String {
    format!("<filter id='{id}' x='-100%' y='-100%' width='300%' height='300%'><feGaussianBlur stdDeviation='{deviation}'/></filter>")
}

/// Filters, gradients and textures the passes reference; they span the laid-out text box.
pub(super) fn defs(layer: &TextLayer, layout: &Layout) -> String {
    let mut defs = String::from("<defs>");
    if let Some(shadow) = layer.runs.iter().find_map(|r| r.shadow.as_ref()) {
        defs.push_str(&blur_def("tt-shadow", shadow.blur / 2.));
    }
    if let Some(glow) = layer.runs.iter().find_map(|r| r.glow.as_ref()) {
        defs.push_str(&blur_def("tt-glow", glow.radius / 2.));
    }
    if let Some(blur) = face_blur(layer) {
        defs.push_str(&blur_def("tt-face-blur", blur / 2.));
    }
    if let Some(blur) = border_blur(layer) {
        defs.push_str(&blur_def("tt-border-blur", blur / 2.));
    }
    for (index, run) in layer.runs.iter().enumerate() {
        if let Some(gradient) = &run.gradient {
            let id = format!("tt-gradient-{index}");
            defs.push_str(&gradient_def(&id, gradient, layout.bbox));
        }
        if let Some(gradient) = run.border.as_ref().and_then(|b| b.gradient.as_ref()) {
            let id = format!("tt-border-gradient-{index}");
            defs.push_str(&gradient_def(&id, gradient, layout.bbox));
        }
        if let Some(Some(href)) = layout.textures.get(index) {
            defs.push_str(&texture_def(index, run, href, layout.bbox));
        }
    }
    defs.push_str("</defs>");
    defs
}
