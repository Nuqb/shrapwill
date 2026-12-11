//! Text layer layout and SVG markup.
//!
//! A layout pass shapes the text once with the template fonts and records every glyph origin.
//! Animated layers then draw each character at its recorded origin, so per-character motion
//! never shifts the settled line.
use super::animators::{Animator, GlyphState};
use super::blocks::BlockState;
use super::motion::{motion, Motion};
use super::paint::{pass_element, passes, run_paint};
use crate::model::{TextAlign, TextLayer, TextRun};
use crate::render::title_svg::escape_xml;
use resvg::usvg;
use std::fmt::Write;

pub(super) struct Glyph {
    pub text: String,
    pub run: usize,
    pub x: f64,
    pub y: f64,
    pub advance: f64,
}

pub(super) struct Segment {
    pub run: usize,
    pub text: String,
}

/// Shaped text in content coordinates; `bbox` is `[x, y, width, height]`.
pub(super) struct Layout {
    pub lines: Vec<Vec<Segment>>,
    pub baselines: Vec<f64>,
    pub glyphs: Vec<Glyph>,
    pub bbox: [f64; 4],
    /// Per run, the escaped path of its installed texture image.
    pub textures: Vec<Option<String>>,
}

impl Layout {
    pub fn center(&self) -> (f64, f64) {
        (
            self.bbox[0] + self.bbox[2] / 2.,
            self.bbox[1] + self.bbox[3] / 2.,
        )
    }
}

/// Splits run text (or the slot text, styled like the first run) into lines of segments.
pub(super) fn segments(layer: &TextLayer, slot_text: Option<&str>) -> Vec<Vec<Segment>> {
    let pieces: Vec<(usize, &str)> = match slot_text {
        Some(text) => vec![(0, text)],
        None => layer
            .runs
            .iter()
            .enumerate()
            .map(|(i, run)| (i, run.text.as_str()))
            .collect(),
    };
    let mut lines = vec![vec![]];
    for (run, text) in pieces {
        for (n, part) in text.split('\n').enumerate() {
            if n > 0 {
                lines.push(vec![]);
            }
            let line = lines.last_mut().expect("at least one line");
            if !part.is_empty() {
                line.push(Segment {
                    run,
                    text: part.to_string(),
                });
            }
        }
    }
    lines
}

fn line_size(layer: &TextLayer, line: &[Segment]) -> f64 {
    line.iter()
        .map(|segment| layer.runs[segment.run].font_size)
        .fold(0., f64::max)
        .max(layer.runs[0].font_size * if line.is_empty() { 1. } else { 0. })
}

fn baselines(layer: &TextLayer, lines: &[Vec<Segment>]) -> Vec<f64> {
    let mut top = 0.;
    lines
        .iter()
        .map(|line| {
            let size = line_size(layer, line);
            let baseline = top + size;
            top += size * 1.2 + layer.layout.line_spacing;
            baseline
        })
        .collect()
}

fn anchor(align: TextAlign) -> &'static str {
    match align {
        TextAlign::Left => "start",
        TextAlign::Center => "middle",
        TextAlign::Right => "end",
    }
}

pub(super) fn font_attrs(run: &TextRun) -> String {
    let family = escape_xml(&run.font_family.replace(['\'', '"'], ""));
    format!(
        "font-family=\"'{family}', 'Segoe UI', sans-serif\" font-size='{}' font-weight='{}' font-style='{}'",
        run.font_size,
        run.font_weight,
        if run.italic { "italic" } else { "normal" }
    )
}

fn layout_markup(layer: &TextLayer, lines: &[Vec<Segment>], baselines: &[f64]) -> String {
    let mut svg = String::from("<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16'>");
    for (line, baseline) in lines.iter().zip(baselines) {
        let _ = write!(
            svg,
            "<text x='0' y='{baseline}' text-anchor='{}' letter-spacing='{}' xml:space='preserve'>",
            anchor(layer.layout.align),
            layer.layout.char_spacing
        );
        for segment in line {
            let run = &layer.runs[segment.run];
            let _ = write!(
                svg,
                "<tspan {}>{}</tspan>",
                font_attrs(run),
                escape_xml(&segment.text)
            );
        }
        svg.push_str("</text>");
    }
    svg.push_str("</svg>");
    svg
}

fn collect_glyphs(group: &usvg::Group, out: &mut Vec<(String, f64, f64)>) {
    for node in group.children() {
        match node {
            usvg::Node::Group(child) => collect_glyphs(child, out),
            usvg::Node::Text(text) => {
                let glyphs = text.layouted().iter().flat_map(|s| &s.positioned_glyphs);
                out.extend(glyphs.map(|g| {
                    let ts = g.transform();
                    (g.text.clone(), ts.tx as f64, ts.ty as f64)
                }));
            }
            _ => {}
        }
    }
}

/// Assigns run indices and advances to shaped glyphs in reading order.
fn attribute_glyphs(lines: &[Vec<Segment>], raw: Vec<(String, f64, f64)>) -> Vec<Glyph> {
    let runs: Vec<usize> = lines
        .iter()
        .flatten()
        .flat_map(|segment| segment.text.chars().map(move |_| segment.run))
        .collect();
    let mut cursor = 0;
    let mut glyphs: Vec<Glyph> = raw
        .into_iter()
        .filter(|(text, ..)| !text.is_empty())
        .map(|(text, x, y)| {
            let run = runs.get(cursor).or(runs.last()).copied().unwrap_or(0);
            cursor += text.chars().count();
            Glyph {
                text,
                run,
                x,
                y,
                advance: 0.,
            }
        })
        .collect();
    for i in 0..glyphs.len() {
        let next = glyphs.get(i + 1).filter(|next| next.y == glyphs[i].y);
        glyphs[i].advance = next.map_or(0., |next| (next.x - glyphs[i].x).max(0.));
    }
    glyphs
}

pub(super) fn layout(
    layer: &TextLayer,
    slot_text: Option<&str>,
    options: &usvg::Options<'_>,
) -> Result<Layout, String> {
    let lines = segments(layer, slot_text);
    let baselines = baselines(layer, &lines);
    let tree = usvg::Tree::from_str(&layout_markup(layer, &lines, &baselines), options)
        .map_err(|e| e.to_string())?;
    let mut raw = vec![];
    collect_glyphs(tree.root(), &mut raw);
    let rect = tree.root().abs_bounding_box();
    let mut glyphs = attribute_glyphs(&lines, raw);
    for glyph in glyphs.iter_mut().filter(|glyph| glyph.advance == 0.) {
        glyph.advance = layer.runs[glyph.run].font_size * 0.5;
    }
    Ok(Layout {
        lines,
        baselines,
        glyphs,
        bbox: [
            rect.x() as f64,
            rect.y() as f64,
            rect.width() as f64,
            rect.height() as f64,
        ],
        textures: vec![],
    })
}

/// Whole lines drawn as shaped text, used when no character animation is active.
pub(super) fn static_markup(layer: &TextLayer, layout: &Layout) -> String {
    let mut svg = String::new();
    for pass in passes(layer) {
        for (line, baseline) in layout.lines.iter().zip(&layout.baselines) {
            let _ = write!(
                svg,
                "<text x='0' y='{baseline}' text-anchor='{}' letter-spacing='{}' xml:space='preserve' {}>",
                anchor(layer.layout.align),
                layer.layout.char_spacing,
                pass_element(layer, pass)
            );
            for segment in line {
                let run = &layer.runs[segment.run];
                let paint = run_paint(run, segment.run, pass, layout);
                let _ = write!(
                    svg,
                    "<tspan {} {paint}>{}</tspan>",
                    font_attrs(run),
                    escape_xml(&segment.text)
                );
            }
            svg.push_str("</text>");
        }
    }
    svg
}

/// Animation state for one layer at a template time: active per-character animators with
/// their reveal amounts, and whole-text states (in animation first). Unknown ids are skipped.
pub(super) struct Reveal {
    cursors: Vec<super::cursor::Cursor>,
    glyphs: Vec<(Animator, f64)>,
    pub blocks: Vec<BlockState>,
}

impl Reveal {
    pub fn at(layer: &TextLayer, t: f64) -> Self {
        let progress = |elapsed: f64, duration: f64| {
            if duration <= 0. {
                1.
            } else {
                (elapsed / duration).clamp(0., 1.)
            }
        };
        let active = [
            (&layer.in_anim, t - layer.common.start),
            (&layer.out_anim, layer.common.end - t),
        ];
        let mut reveal = Self {
            cursors: vec![],
            glyphs: vec![],
            blocks: vec![],
        };
        for (anim, elapsed) in active {
            let Some(anim) = anim else { continue };
            let amount = progress(elapsed, anim.duration);
            reveal.add(&anim.id, amount, anim.duration);
        }
        reveal
    }
    pub(super) fn add(&mut self, id: &str, amount: f64, duration: f64) {
        match motion(id) {
            Some(Motion::Glyph(animate)) => self.glyphs.push((animate, amount)),
            Some(Motion::Block(animate)) => self.blocks.push(animate(amount)),
            Some(Motion::Cursor(program)) => self
                .cursors
                .push(super::cursor::Cursor::new(program, amount, duration)),
            None => {}
        }
    }
    /// Whether characters must be drawn one by one.
    pub fn per_character(&self) -> bool {
        !self.glyphs.is_empty() || !self.cursors.is_empty()
    }
    fn state(&self, index: usize, count: usize) -> GlyphState {
        let mut state = GlyphState::SHOWN;
        for (animate, reveal) in &self.glyphs {
            let next = animate(index, count, *reveal);
            state.opacity *= next.opacity;
            state.dx += next.dx;
            state.dy += next.dy;
            state.scale *= next.scale;
            state.rotation += next.rotation;
            state.stretch_x *= next.stretch_x;
            state.blur += next.blur;
        }
        state
    }
}

/// The text box widened by the largest border and a margin for glyph overhangs, which
/// whole-text slides and wipes treat as the text's edges.
pub(super) fn block_area(layer: &TextLayer, layout: &Layout) -> [f64; 4] {
    let size = layer
        .runs
        .iter()
        .map(|run| run.font_size)
        .fold(0., f64::max);
    let border = layer
        .runs
        .iter()
        .filter_map(|run| run.border.as_ref().map(|b| b.width))
        .fold(0., f64::max);
    let pad = size * 0.15 + border * 2.;
    let [x, y, w, h] = layout.bbox;
    [x - pad, y - pad, w + pad * 2., h + pad * 2.]
}

fn glyph_group(glyph: &Glyph, state: GlyphState, size: f64) -> String {
    let (cx, cy) = (glyph.x + glyph.advance / 2., glyph.y - size * 0.35);
    let scale = state.scale.max(0.);
    let blur = state.blur_attribute(size);
    format!(
        "<g {blur} opacity='{}' transform='translate({} {}) rotate({}) scale({} {}) translate({} {})'>",
        state.opacity.clamp(0., 1.),
        cx + state.dx * size,
        cy + state.dy * size,
        state.rotation,
        scale * state.stretch_x,
        scale,
        -cx,
        -cy
    )
}

/// Each visible character drawn at its laid-out origin with its animator state.
pub(super) fn animated_markup(layer: &TextLayer, layout: &Layout, reveal: &Reveal) -> String {
    let visible: Vec<&Glyph> = layout
        .glyphs
        .iter()
        .filter(|glyph| !reveal.cursors.is_empty() || !glyph.text.trim().is_empty())
        .collect();
    let passes = passes(layer);
    let mut svg = String::new();
    let mut stickers = String::new();
    for (index, glyph) in visible.iter().enumerate() {
        let size = layer.runs[glyph.run].font_size;
        for cursor in &reveal.cursors {
            stickers.push_str(&cursor.image(
                index,
                visible.len(),
                [glyph.x, glyph.y, glyph.advance, size],
            ));
        }
        if reveal
            .cursors
            .iter()
            .any(|c| !c.visible(index, visible.len()))
        {
            continue;
        }
        let state = reveal.state(index, visible.len());
        if state.opacity <= 0.001 {
            continue;
        }
        let run = &layer.runs[glyph.run];
        svg.push_str(&glyph_group(glyph, state, run.font_size));
        for pass in &passes {
            let _ = write!(
                svg,
                "<text x='{}' y='{}' xml:space='preserve' {}><tspan {} {}>{}</tspan></text>",
                glyph.x,
                glyph.y,
                pass_element(layer, *pass),
                font_attrs(run),
                run_paint(run, glyph.run, *pass, layout),
                escape_xml(&glyph.text)
            );
        }
        svg.push_str("</g>");
    }
    svg.push_str(&stickers);
    svg
}
