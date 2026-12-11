use super::title_format_svg;
use crate::{Title, TitlePath, TitlePathKind};

pub(super) fn escape_xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

pub(super) struct Design {
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) font: f64,
    pub(super) anchor: &'static str,
    pub(super) family: String,
    pub(super) weight: u32,
    pub(super) spacing: f64,
    /// Line height as a multiple of the font size.
    pub(super) line_height: f64,
    pub(super) italic: bool,
    pub(super) underline: bool,
    pub(super) path: TitlePath,
}

impl Design {
    /// Position and typography attributes of one text line.
    pub(super) fn text_attributes(&self, index: usize) -> String {
        let position = if self.path.kind == TitlePathKind::Straight {
            format!("x='{}' y='{}' ", self.x, self.baseline(index))
        } else {
            String::new()
        };
        let mut attrs = format!(
            "{position}text-anchor='{}' font-family='{}' font-weight='{}' font-size='{}' letter-spacing='{}'",
            self.anchor,
            escape_xml(&self.family),
            self.weight,
            self.font,
            self.spacing
        );
        if self.italic {
            attrs.push_str(" font-style='italic'");
        }
        if self.underline {
            attrs.push_str(" text-decoration='underline'");
        }
        attrs
    }

    pub(super) fn baseline(&self, index: usize) -> f64 {
        self.y + index as f64 * self.font * self.line_height
    }

    pub(super) fn text_contents(&self, index: usize, line: &str) -> String {
        let text = escape_xml(line);
        if self.path.kind == TitlePathKind::Straight {
            return text;
        }
        let offset = match self.path.kind {
            TitlePathKind::Bezier => self.path.offset,
            TitlePathKind::Circle => 50.,
            _ => match self.anchor {
                "start" => 7.5,
                "end" => 92.5,
                _ => 50.,
            },
        };
        format!(
            "<textPath xlink:href='#title-path-{index}' startOffset='{offset}%'>{text}</textPath>"
        )
    }
}
fn design(title: &Title, width: f64) -> Design {
    let (x, y, anchor) = match title.style.as_str() {
        "lower" => (width * 0.075, 853.2, "start"),
        "label" => (width * 0.075, 918., "start"),
        "caption" => (width * 0.5, 875., "middle"),
        "credits" => (width * 0.5, 680., "middle"),
        _ => (width * 0.5, 518.4, "middle"),
    };
    let family = match title.style.as_str() {
        "cinematic" | "quote" | "retro" => "Georgia",
        _ => "Segoe UI",
    };
    let weight = match title.style.as_str() {
        "caption" | "headline" | "outline" => 800,
        "minimal" | "credits" => 400,
        _ => 600,
    };
    let spacing = match title.style.as_str() {
        "cinematic" => 8.,
        "minimal" => 3.,
        "label" => 4.,
        _ => 0.,
    };
    Design {
        x,
        y,
        font: title.font_size,
        anchor,
        family: family.into(),
        weight,
        spacing,
        line_height: 1.2,
        italic: false,
        underline: false,
        path: TitlePath::default(),
    }
}

fn decoration(style: &str, d: &Design, width: f64, lines: usize) -> String {
    let x = d.x;
    let y = d.y;
    let f = d.font;
    let line = d.line_height;
    let height = f * (lines as f64 * line + 0.7);
    match style {
        "lower" => format!("<rect x='{}' y='{}' width='{}' height='{height}' rx='6' fill='#12151d' fill-opacity='0.8'/><rect x='{}' y='{}' width='6' height='{height}' fill='#38dfc3'/>",x-24.,y-f*1.15,width*0.62,x-24.,y-f*1.15),
        "label" => format!("<rect x='{}' y='{}' width='{}' height='{height}' rx='12' fill='#12151d' fill-opacity='0.85'/><circle cx='{}' cy='{}' r='6' fill='#38dfc3'/>",x-32.,y-f*1.15,width*0.56,x-18.,y-f*0.34),
        "caption" => format!("<rect x='{}' y='{}' width='{}' height='{height}' rx='14' fill='#10131b' fill-opacity='0.78'/>",width*0.08,y-f*1.15,width*0.84),
        "headline" => format!("<rect x='{}' y='{}' width='{}' height='8' fill='#38dfc3'/>",width*0.3,y+f*(lines as f64-1.)*line+32.,width*0.4),
        "quote" => format!("<path d='M {} {} h -42 v {} h 42' fill='none' stroke='#38dfc3' stroke-width='6'/>",width*0.12,y-f*1.1,height),
        "cinematic" => format!("<path d='M {} {} H {} M {} {} H {}' stroke='#ffffff' stroke-opacity='0.6' stroke-width='2'/>",width*0.35,y-f-36.,width*0.65,width*0.35,y+f*(lines as f64-1.)*line+40.,width*0.65),
        _ => String::new(),
    }
}

fn text_svg(title: &Title, d: &Design, line: &str, index: usize) -> String {
    let color = &title.color;
    let attrs = d.text_attributes(index);
    let text = d.text_contents(index, line);
    if let Some(markup) = super::lettering::render(title, d, index, &text) {
        return markup;
    }
    if let Some(paint) = crate::creative::titles()
        .iter()
        .find(|preset| preset.style == title.style)
        .and_then(|preset| preset.paint.as_ref())
    {
        return painted_text(&attrs, &text, color, paint);
    }
    match title.style.as_str() {
        "quick-3d" => {
            let mut layers = String::new();
            for depth in (1..=8).rev() {
                layers.push_str(&format!("<g transform='translate({depth},{depth})'><text {attrs} fill='#485469'>{text}</text></g>"));
            }
            format!("{layers}<text {attrs} fill='{color}'>{text}</text>")
        }
        "outline" => format!("<text {attrs} fill='none' stroke='{color}' stroke-width='3' stroke-linejoin='round'>{text}</text>"),
        "neon" => format!("<text {attrs} fill='none' stroke='{color}' stroke-opacity='0.2' stroke-width='16'>{text}</text><text {attrs} fill='none' stroke='{color}' stroke-opacity='0.4' stroke-width='7'>{text}</text><text {attrs} fill='{color}'>{text}</text>"),
        "retro" => format!("<g transform='translate(5,6)'><text {attrs} fill='#a64c42'>{text}</text></g><text {attrs} fill='{color}'>{text}</text>"),
        _ => format!("<text {attrs} fill='{color}'>{text}</text>"),
    }
}

fn painted_text(
    attrs: &str,
    text: &str,
    color: &str,
    paint: &crate::creative::TitlePaint,
) -> String {
    let shadow = &paint.shadow;
    let stroke = &paint.stroke;
    let blur = paint.shadow_blur / 2.;
    let opacity = paint.opacity;
    let stroke_opacity = paint.stroke_opacity;
    let shadow_opacity = paint.shadow_opacity;
    // SVG strokes straddle the glyph contour; double the outward border radius.
    let stroke_width = paint.stroke_width * 2.;
    format!("<defs><filter id='title-shadow' x='-50%' y='-50%' width='200%' height='200%'><feGaussianBlur stdDeviation='{blur}'/></filter></defs><text {attrs} fill='{shadow}' stroke='{shadow}' stroke-width='{stroke_width}' opacity='{shadow_opacity}' filter='url(#title-shadow)'>{text}</text><text {attrs} fill='none' stroke='{stroke}' stroke-width='{stroke_width}' stroke-opacity='{stroke_opacity}' stroke-linejoin='round'>{text}</text><text {attrs} fill='{color}' fill-opacity='{opacity}'>{text}</text>")
}

fn styled_design(title: &Title, width: f64) -> (Title, Design) {
    let preset = crate::creative::titles()
        .iter()
        .find(|p| p.style == title.style);
    let mut styled = title.clone();
    if let Some(p) = preset {
        if p.paint.is_none() {
            styled.style = p.base.clone();
        }
    }
    let mut d = design(&styled, width);
    if let Some(p) = preset {
        d.y = p.position * 1080.;
        d.spacing = p.spacing;
        d.weight = p.weight;
        d.family = p.family.clone();
        let longest = title
            .text
            .lines()
            .take(8)
            .map(|line| line.chars().count())
            .max()
            .unwrap_or(1)
            .max(1) as f64;
        let available = width * 0.82 - (longest - 1.) * d.spacing;
        d.font = d.font.min((available / (longest * 0.7)).max(8.));
    }
    (styled, d)
}

pub(super) fn title_svg(title: &Title, width: u32, height: u32) -> String {
    let scale = height as f64 / 1080.;
    let canvas_width = width as f64 / scale;
    let (mut styled, mut d) = styled_design(title, canvas_width);
    title_format_svg::apply_format(&mut d, &title.format, canvas_width);
    let preset = crate::creative::titles()
        .iter()
        .find(|p| p.style == title.style);
    let mut lines: Vec<String> = title
        .text
        .lines()
        .take(8)
        .map(|line| title_format_svg::apply_case(line, &title.format.text_case))
        .collect();
    if title.caption.is_some() {
        lines = super::caption_layout::wrap(lines, canvas_width * 0.88, d.font, d.spacing);
    }
    title_format_svg::place_text_block(&mut d, title.format.vertical_anchor, lines.len());
    let paths = title_format_svg::text_paths(&d, canvas_width, lines.len());
    let mut backdrop = decoration(&styled.style, &d, canvas_width, lines.len().max(1));
    if let Some(p) = preset {
        backdrop = backdrop.replace("#38dfc3", &p.accent);
    }
    backdrop.push_str(&title_format_svg::format_layers(&title.format, &d, &lines));
    if let Some(fill) = &title.format.fill {
        if let Some(definition) = super::title_fill_svg::definition(fill) {
            backdrop.push_str(&definition);
            styled.color = "url(#title-fill)".into();
        }
    }
    let text = lines
        .iter()
        .enumerate()
        .map(|(i, line)| text_svg(&styled, &d, line, i))
        .collect::<String>();
    if let Some(opacity) = title.format.fill_opacity {
        backdrop.push_str(&format!("<g opacity='{opacity}'>{text}</g>"));
    } else {
        backdrop.push_str(&text);
    }
    let perspective = &title.format.perspective;
    if perspective.enabled && perspective.blur > 0. {
        backdrop = title_format_svg::blur_title(&backdrop, canvas_width, perspective.blur / 2.);
    }
    format!("<svg xmlns='http://www.w3.org/2000/svg' xmlns:xlink='http://www.w3.org/1999/xlink' width='{width}' height='{height}' viewBox='0 0 {canvas_width} 1080'>{paths}{backdrop}</svg>")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn title_markup_escapes_text_and_bounds_lines() {
        let title = Title {
            text: "<script> & \"hello\"\n2\n3\n4\n5\n6\n7\n8\n9".into(),
            style: "outline".into(),
            font_size: 72.,
            color: "#ffffff".into(),
            image_path: None,
            template: None,
            format: Default::default(),
            caption: None,
        };
        let svg = title_svg(&title, 1920, 1080);
        assert!(svg.contains("&lt;script&gt; &amp; &quot;hello&quot;"));
        assert!(!svg.contains(">9</text>"));
        assert!(svg.contains("fill='none' stroke='#ffffff'"));
    }

    #[test]
    fn imported_treatment_reaches_title_renderer() {
        let preset = crate::creative::titles()
            .iter()
            .find(|p| p.paint.is_some())
            .unwrap();
        let title = Title {
            text: "Imported <title>".into(),
            style: preset.style.clone(),
            font_size: preset.font_size,
            color: preset.color.clone(),
            image_path: None,
            template: None,
            format: Default::default(),
            caption: None,
        };
        let svg = title_svg(&title, 1920, 1080);
        assert!(svg.contains("feGaussianBlur"));
        assert!(svg.contains("stroke-opacity='0.7411764705882353'"));
        assert!(svg.contains("Imported &lt;title&gt;"));
        let tree = resvg::usvg::Tree::from_str(&svg, &resvg::usvg::Options::default());
        assert!(tree.is_ok(), "imported title must remain valid SVG");
    }

    #[test]
    fn user_formatting_reaches_title_renderer() {
        let mut title = Title::preset("plain".into());
        title.text = "hello world".into();
        let format = &mut title.format;
        format.font_family = "Georgia".into();
        format.bold = Some(true);
        format.italic = true;
        format.underline = true;
        format.text_case = "title".into();
        format.align = "left".into();
        format.background.enabled = true;
        format.outline.enabled = true;
        format.outline.color = "#ff0000".into();
        format.shadow.enabled = true;
        let svg = title_svg(&title, 1920, 1080);
        assert!(svg.contains("font-family='Georgia'"));
        assert!(svg.contains("font-weight='700'"));
        assert!(svg.contains("font-style='italic'"));
        assert!(svg.contains("text-decoration='underline'"));
        assert!(svg.contains("text-anchor='start'"));
        assert!(svg.contains(">Hello World</text>"));
        assert!(svg.contains("stroke='#ff0000' stroke-width='8'"));
        assert!(svg.contains("title-format-shadow"));
        assert!(svg.contains("<rect"));
        let tree = resvg::usvg::Tree::from_str(&svg, &resvg::usvg::Options::default());
        assert!(tree.is_ok(), "formatted title must remain valid SVG");
    }

    #[test]
    fn untouched_format_draws_the_style_unchanged() {
        let title = Title::preset("plain".into());
        let svg = title_svg(&title, 1920, 1080);
        assert!(!svg.contains("title-format-shadow"));
        assert!(!svg.contains("font-style"));
        assert!(!svg.contains("<rect"));
    }
}
