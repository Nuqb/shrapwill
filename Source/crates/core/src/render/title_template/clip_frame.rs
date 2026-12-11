use super::{
    blocks,
    motion::{self, Motion},
    MediaSettings, TemplateAssets, TemplateRenderer,
};
use crate::{pack_motions, Clip};
use resvg::{tiny_skia::Pixmap, usvg};
use std::{
    fmt::Write,
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
};

fn animator(id: &str) -> Option<String> {
    if !id.starts_with("motion:text:") {
        return None;
    }
    pack_motions()
        .iter()
        .find(|motion| motion.id == id)?
        .animator
        .clone()
}

pub fn has_text_motion(clip: &Clip) -> bool {
    clip.title.is_some()
        && clip
            .props
            .animation
            .as_ref()
            .is_some_and(|a| animator(&a.in_preset).is_some() || animator(&a.out_preset).is_some())
}

pub(super) struct ClipRenderer<'a> {
    clip: &'a Clip,
    template: Option<TemplateRenderer<'a>>,
    incoming: Option<String>,
    outgoing: Option<String>,
    fps: f64,
}

impl<'a> ClipRenderer<'a> {
    pub(super) fn new(
        clip: &'a Clip,
        fps: f64,
        assets: &'a dyn TemplateAssets,
        media: Option<MediaSettings>,
    ) -> Self {
        let settings = clip.props.animation.as_ref();
        let template = clip
            .title
            .as_ref()
            .and_then(|title| title.template.as_deref())
            .map(|t| TemplateRenderer::new(t, assets, media));
        Self {
            clip,
            template,
            fps,
            incoming: settings.and_then(|a| animator(&a.in_preset)),
            outgoing: settings.and_then(|a| animator(&a.out_preset)),
        }
    }
    fn active(&self, local: i64) -> Option<(&str, f64)> {
        let span =
            (self.clip.props.animation.as_ref()?.frames as f64).min(self.clip.duration as f64 / 2.);
        if (local as f64) < span {
            return Some((self.incoming.as_deref()?, local as f64 / span));
        }
        let left = self.clip.duration - local;
        if (left as f64) <= span {
            return Some((self.outgoing.as_deref()?, (left - 1).max(0) as f64 / span));
        }
        None
    }
    pub(super) fn frame(&mut self, local: i64, size: (u32, u32)) -> Result<Pixmap, String> {
        let duration = self.clip.props.animation.as_ref().map_or(1., |a| {
            (a.frames as f64).min(self.clip.duration as f64 / 2.) / self.fps
        });
        let active = self
            .active(local)
            .map(|(id, p)| (id.to_owned(), p, duration));
        let title = self.clip.title.as_ref().ok_or("Missing title")?;
        if let Some(renderer) = self.template.as_mut() {
            renderer.extra_motion = active;
            let t = super::template_time(
                renderer.template.duration,
                self.clip.duration as f64 / self.fps,
                local as f64 / self.fps,
            );
            return renderer.render(t, size);
        }
        let mut svg = crate::render::title_svg::title_svg(title, size.0, size.1);
        let options = crate::render::titles::system_font_options();
        if let Some((id, p, duration)) = active {
            svg = animated_svg(svg, &options, &id, p, duration)?;
        }
        let image = crate::render::titles::rasterized_title(&svg, &options)?;
        crate::render::title_perspective::project(image, &title.format.perspective)
    }
}

// Shape the original styled text first. Each paint pass retains its own fill, stroke,
// filters and parent transform, including glyph positions along curved baselines.
fn animated_svg(
    svg: String,
    options: &usvg::Options,
    id: &str,
    progress: f64,
    duration: f64,
) -> Result<String, String> {
    let Some(program) = motion::motion(id) else {
        return Ok(svg);
    };
    let mut index = 0;
    let tagged = svg
        .split_inclusive("<text ")
        .map(|s| {
            if s.ends_with("<text ") {
                index += 1;
                format!("{s}id='motion-text-{index}' ")
            } else {
                s.into()
            }
        })
        .collect::<String>();
    let tree = usvg::Tree::from_str(&tagged, options).map_err(|e| e.to_string())?;
    let xml = usvg::roxmltree::Document::parse(&tagged).map_err(|e| e.to_string())?;
    let mut edits = vec![];
    let mut lines = Vec::new();
    let mut positions = std::collections::HashMap::new();
    let mut count = 0;
    for node in xml.descendants().filter(|n| n.has_tag_name("text")) {
        let Some(usvg::Node::Text(text)) = node.attribute("id").and_then(|id| tree.node_by_id(id))
        else {
            continue;
        };
        let glyphs: Vec<_> = text
            .layouted()
            .iter()
            .flat_map(|s| &s.positioned_glyphs)
            .collect();
        let line_key = (
            glyphs
                .first()
                .map(|g| (g.transform().tx.to_bits(), g.transform().ty.to_bits())),
            glyphs.iter().map(|g| g.text.as_str()).collect::<String>(),
        );
        let start = *positions.entry(line_key).or_insert_with(|| {
            let start = count;
            count += glyphs.len();
            start
        });
        lines.push((node, text, start));
    }
    for (node, text, start) in lines {
        let range = node.range();
        let replacement = match &program {
            Motion::Block(run) => {
                let r = text.bounding_box();
                blocks::wrap(
                    tagged[range.clone()].to_owned(),
                    &[run(progress)],
                    [
                        r.x() as f64,
                        r.y() as f64,
                        r.width() as f64,
                        r.height() as f64,
                    ],
                )
            }
            Motion::Glyph(run) => glyph_markup(node, text, Some(*run), progress, None),
            Motion::Cursor(program) => {
                let cursor = super::cursor::Cursor::new(program.clone(), progress, duration);
                glyph_markup(node, text, None, progress, Some((&cursor, start, count)))
            }
        };
        edits.push((range, replacement));
    }
    let mut out = tagged;
    for (range, text) in edits.into_iter().rev() {
        out.replace_range(range, &text);
    }
    Ok(out)
}

fn glyph_markup(
    node: usvg::roxmltree::Node,
    text: &usvg::Text,
    run: Option<super::animators::Animator>,
    progress: f64,
    cursor: Option<(&super::cursor::Cursor, usize, usize)>,
) -> String {
    use crate::render::title_svg::escape_xml;
    let mut attrs = String::new();
    for a in node
        .attributes()
        .filter(|a| !matches!(a.name(), "x" | "y" | "id" | "text-anchor"))
    {
        let _ = write!(attrs, " {}=\"{}\"", a.name(), escape_xml(a.value()));
    }
    let size = node
        .attribute("font-size")
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(48.);
    let glyphs: Vec<_> = text
        .layouted()
        .iter()
        .flat_map(|s| &s.positioned_glyphs)
        .filter(|g| cursor.is_some() || !g.text.trim().is_empty())
        .collect();
    let mut body = String::new();
    let mut sticker = String::new();
    for (i, g) in glyphs.iter().enumerate() {
        if let Some((program, start, count)) = cursor {
            let t = g.transform();
            let advance = glyphs
                .get(i + 1)
                .map(|n| (n.transform().tx - t.tx) as f64)
                .filter(|a| a.abs() > 0.001)
                .unwrap_or(size * 0.6);
            sticker.push_str(&program.image(
                start + i,
                count,
                [t.tx as f64, t.ty as f64, advance, size],
            ));
            if !program.visible(start + i, count) {
                continue;
            }
        }
        let s = run.map_or(super::GlyphState::SHOWN, |f| f(i, glyphs.len(), progress));
        if s.opacity <= 0.001 {
            continue;
        }
        let blur = s.blur_attribute(size);
        let t = g.transform();
        let x = t.tx as f64 + s.dx * size;
        let y = t.ty as f64 + s.dy * size;
        let angle = (t.ky as f64).atan2(t.sx as f64).to_degrees() + s.rotation;
        let _=write!(body,"<g {blur} opacity='{}' transform='translate({x} {y}) rotate({angle}) scale({} {})'><text {attrs}>{}</text></g>",s.opacity,s.scale*s.stretch_x,s.scale,escape_xml(&g.text));
    }
    body.push_str(&sticker);
    body
}

pub fn clip_preview_frame(
    clip: &Clip,
    fps: f64,
    local: i64,
    size: (u32, u32),
    cache: &Path,
    assets: &dyn TemplateAssets,
) -> Result<PathBuf, String> {
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    "clip-title-motion-v1".hash(&mut hash);
    serde_json::to_string(&clip.title)
        .map_err(|e| e.to_string())?
        .hash(&mut hash);
    serde_json::to_string(&clip.props.animation)
        .map_err(|e| e.to_string())?
        .hash(&mut hash);
    (local, clip.duration, fps.to_bits(), size).hash(&mut hash);
    if let Some(t) = clip.title.as_ref().and_then(|t| t.template.as_ref()) {
        super::support(t, assets).missing_blobs.hash(&mut hash);
    }
    let path = cache.join(format!("{:016x}.png", hash.finish()));
    if path.is_file() {
        return Ok(path);
    }
    std::fs::create_dir_all(cache).map_err(|e| e.to_string())?;
    let media = assets.ffmpeg().map(|ffmpeg| MediaSettings {
        ffmpeg,
        cancel: Default::default(),
        window_frames: 1,
    });
    let frame = ClipRenderer::new(clip, fps, assets, media).frame(local, size)?;
    let tmp = path.with_extension(format!("{}.partial", crate::model::id()));
    frame.save_png(&tmp).map_err(|e| e.to_string())?;
    crate::model::replace_file(&tmp, &path)?;
    super::preview::evict(cache);
    Ok(path)
}

/// Fourteen small samples of the same animator used to render a selected title.
pub fn motion_strip(id: &str, cache: &Path) -> Result<PathBuf, String> {
    if !super::is_supported(id) {
        return Err("Unknown title animator".into());
    }
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    id.hash(&mut hash);
    let path = cache.join(format!("sample-v1-{:016x}.png", hash.finish()));
    if path.is_file() {
        return Ok(path);
    }
    std::fs::create_dir_all(cache).map_err(|e| e.to_string())?;
    let mut strip = Pixmap::new(96 * 14, 96).ok_or("Invalid sample size")?;
    let options = crate::render::titles::system_font_options();
    let svg="<svg xmlns='http://www.w3.org/2000/svg' width='96' height='96'><text x='48' y='54' text-anchor='middle' fill='white' font-size='22' font-family='Segoe UI'>ABCD</text></svg>";
    for i in 0..14 {
        let frame = animated_svg(svg.into(), &options, id, i as f64 / 13., 1.)?;
        let image = crate::render::titles::rasterized_title(&frame, &options)?;
        strip.draw_pixmap(
            96 * i,
            0,
            image.as_ref(),
            &Default::default(),
            Default::default(),
            None,
        );
    }
    let tmp = path.with_extension(format!("{}.partial", crate::model::id()));
    strip.save_png(&tmp).map_err(|e| e.to_string())?;
    crate::model::replace_file(&tmp, &path)?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn character_frames_reveal_the_original_styled_text() {
        let options = crate::render::titles::system_font_options();
        let title = crate::Title::preset("neon".into());
        let svg = crate::render::title_svg::title_svg(&title, 480, 270);
        let alpha = |p| {
            let markup = animated_svg(svg.clone(), &options, "Type Writer", p, 1.).unwrap();
            crate::render::titles::rasterized_title(&markup, &options)
                .unwrap()
                .pixels()
                .iter()
                .filter(|px| px.alpha() > 40)
                .count()
        };
        let mid = alpha(0.5);
        assert_eq!(alpha(0.), 0);
        assert!(mid > 0 && alpha(1.) > mid);
    }
}
