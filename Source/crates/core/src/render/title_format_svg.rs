//! Draws a static title's user formatting: typography overrides, background box,
//! drop shadow, and outline. Layers sit between the style's decoration and its text.
use super::title_svg::Design;
use crate::{TitleFormat, TitlePathKind, TitleVerticalAnchor};

/// Applies typography and placement overrides to a style's design.
pub(super) fn apply_format(d: &mut Design, format: &TitleFormat, width: f64) {
    if !format.font_family.trim().is_empty() {
        d.family = format.font_family.trim().to_string();
    }
    match format.bold {
        Some(true) => d.weight = d.weight.max(700),
        Some(false) => d.weight = 400,
        None => {}
    }
    if let Some(spacing) = format.letter_spacing {
        d.spacing = spacing;
    }
    if let Some(line) = format.line_spacing {
        d.line_height = line;
    }
    if let Some(vertical) = format.vertical {
        d.y = vertical * 1080.;
    }
    d.italic = format.italic;
    d.underline = format.underline;
    d.path = format.path.clone();
    let (x, anchor) = match format.align.as_str() {
        "left" => (width * 0.075, "start"),
        "center" => (width * 0.5, "middle"),
        "right" => (width * 0.925, "end"),
        _ => return,
    };
    d.x = x;
    d.anchor = anchor;
}

pub(super) fn place_text_block(d: &mut Design, anchor: TitleVerticalAnchor, lines: usize) {
    let descent = d.font * 0.25 + lines.saturating_sub(1) as f64 * d.font * d.line_height;
    let ascent = d.font * 0.95;
    d.y = match anchor {
        TitleVerticalAnchor::Style => d.y,
        TitleVerticalAnchor::Top => 81. + ascent,
        TitleVerticalAnchor::Middle => 540. + (ascent - descent) / 2.,
        TitleVerticalAnchor::Bottom => 999. - descent,
    };
}

pub(super) fn text_paths(d: &Design, width: f64, lines: usize) -> String {
    let kind = d.path.kind;
    if kind == TitlePathKind::Straight {
        return String::new();
    }
    let rise = d.path.strength * 2.;
    let paths = (0..lines)
        .map(|index| {
            let y = d.baseline(index);
            let path = match kind {
                TitlePathKind::ArchUp => {
                    format!("M 0 {y} Q {} {} {width} {y}", width / 2., y - rise * 2.)
                }
                TitlePathKind::ArchDown => {
                    format!("M 0 {y} Q {} {} {width} {y}", width / 2., y + rise * 2.)
                }
                TitlePathKind::Circle => {
                    let radius = (width * (0.28 - d.path.strength * 0.0016))
                        .max(d.font * 2.)
                        .min(width * 0.48);
                    let x = d.x.clamp(radius, width - radius);
                    let bottom = y + 2. * radius;
                    format!("M {x} {bottom} A {radius} {radius} 0 0 1 {x} {y} A {radius} {radius} 0 0 1 {x} {bottom}")
                }
                TitlePathKind::Wave => format!(
                    "M 0 {y} Q {} {} {} {y} T {width} {y}",
                    width * 0.25,
                    y - rise * 2.,
                    width * 0.5
                ),
                TitlePathKind::Bezier => format!(
                    "M 0 {} C {} {} {} {} {width} {}",
                    y + rise / 2.,
                    width * 0.30,
                    y - rise,
                    width * 0.70,
                    y + rise,
                    y - rise / 2.
                ),
                TitlePathKind::Straight => unreachable!(),
            };
            format!("<path id='title-path-{index}' d='{path}'/>")
        })
        .collect::<String>();
    format!("<defs>{paths}</defs>")
}

/// Changes letter case as the format asks; other text is left as typed.
pub(super) fn apply_case(line: &str, case: &str) -> String {
    match case {
        "upper" => line.to_uppercase(),
        "lower" => line.to_lowercase(),
        "title" => title_case(line),
        _ => line.to_string(),
    }
}

fn title_case(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut word_start = true;
    for c in line.chars() {
        if word_start {
            out.extend(c.to_uppercase());
        } else {
            out.extend(c.to_lowercase());
        }
        word_start = c.is_whitespace();
    }
    out
}

/// Background, shadow, and outline layers drawn beneath the style's text.
pub(super) fn format_layers(format: &TitleFormat, d: &Design, lines: &[String]) -> String {
    let mut svg = String::new();
    if format.background.enabled {
        svg.push_str(&background(format, d, lines));
    }
    if format.shadow.enabled {
        svg.push_str(&shadow(format, d, lines));
    }
    let glow = &format.glow;
    if glow.enabled && glow.intensity > 0. && glow.range > 0. {
        let paint = format!(
            "fill='{}' stroke='{}' stroke-width='2'",
            glow.color, glow.color
        );
        svg.push_str(&blurred_text(
            "glow",
            glow.range / 2.,
            glow.intensity,
            &text_lines(d, lines, &paint),
        ));
    }
    let outline = &format.outline;
    if outline.enabled && outline.width > 0. && outline.opacity > 0. {
        let paint = format!(
            "fill='none' stroke='{}' stroke-width='{}' stroke-linejoin='round'",
            outline.color,
            outline.width * 2.
        );
        svg.push_str(&blurred_text(
            "outline",
            outline.blur / 2.,
            outline.opacity,
            &text_lines(d, lines, &paint),
        ));
    }
    svg
}

fn background(format: &TitleFormat, d: &Design, lines: &[String]) -> String {
    let longest = lines
        .iter()
        .map(|line| line.chars().count())
        .max()
        .unwrap_or(1)
        .max(1) as f64;
    // Estimated from average glyph width; exact metrics are not known before layout.
    let text_width = (longest * d.font * 0.6 + (longest - 1.) * d.spacing).max(0.);
    let pad = d.font * 0.35 + format.background.spread;
    let left = match d.anchor {
        "start" => d.x,
        "end" => d.x - text_width,
        _ => d.x - text_width / 2.,
    } - pad;
    let top = d.y - d.font * 0.95 - pad;
    let height = d.font * (0.95 + 0.25) + (lines.len().max(1) - 1) as f64 * d.font * d.line_height;
    let b = &format.background;
    format!(
        "<rect x='{left}' y='{top}' width='{}' height='{}' rx='{}' fill='{}' fill-opacity='{}'/>",
        text_width + pad * 2.,
        height + pad * 2.,
        b.radius,
        b.color,
        b.opacity
    )
}

fn shadow(format: &TitleFormat, d: &Design, lines: &[String]) -> String {
    let s = &format.shadow;
    let radians = s.angle.to_radians();
    let (dx, dy) = (radians.cos() * s.distance, radians.sin() * s.distance);
    let stroke = if format.outline.enabled {
        format!(
            " stroke='{}' stroke-width='{}'",
            s.color,
            format.outline.width * 2.
        )
    } else {
        String::new()
    };
    let text = text_lines(d, lines, &format!("fill='{}'{stroke}", s.color));
    let shadow = blurred_text("shadow", s.blur / 2., s.opacity, &text);
    format!("<g transform='translate({dx},{dy})'>{shadow}</g>")
}

fn blurred_text(id: &str, blur: f64, opacity: f64, text: &str) -> String {
    if blur == 0. {
        return format!("<g opacity='{opacity}'>{text}</g>");
    }
    format!("<defs><filter id='title-format-{id}' x='-100%' y='-100%' width='300%' height='300%'><feGaussianBlur stdDeviation='{blur}'/></filter></defs><g opacity='{opacity}' filter='url(#title-format-{id})'>{text}</g>")
}

pub(super) fn blur_title(svg: &str, width: f64, blur: f64) -> String {
    format!("<defs><filter id='title-format-perspective' filterUnits='userSpaceOnUse' x='0' y='0' width='{width}' height='1080'><feGaussianBlur stdDeviation='{blur}'/></filter></defs><g filter='url(#title-format-perspective)'>{svg}</g>")
}

fn text_lines(d: &Design, lines: &[String], paint: &str) -> String {
    lines
        .iter()
        .enumerate()
        .map(|(index, line)| {
            format!(
                "<text {} {paint}>{}</text>",
                d.text_attributes(index),
                d.text_contents(index, line)
            )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn title_case_capitalizes_each_word() {
        assert_eq!(apply_case("hello WIDE world", "title"), "Hello Wide World");
        assert_eq!(apply_case("Mixed", "upper"), "MIXED");
        assert_eq!(apply_case("Mixed", ""), "Mixed");
    }
}
