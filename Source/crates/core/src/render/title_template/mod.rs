//! Frame renderer for layered, animated title templates.
//!
//! Each visible layer is drawn into its own frame-sized layer and composited with its blend
//! mode and opacity. Text and shapes render through resvg with the template's own fonts;
//! media layers decode through FFmpeg. Missing content and unknown animators never fail a
//! frame: the affected layer is skipped or drawn statically and reported by [`support`].
mod clip_frame;
pub use clip_frame::{clip_preview_frame, has_text_motion, motion_strip};
mod animators;
mod assets;
mod blocks;
mod cursor;
pub(super) mod export;
mod keyframes;
mod media;
mod motion;
mod paint;
mod preview;
#[cfg(test)]
mod tests;
mod text;

pub use animators::{animator, GlyphState};
pub use assets::{PackAssets, TemplateAssets};
pub use blocks::{block_animator, BlockState};
pub use keyframes::{evaluate, transform_at};
pub use media::MediaSettings;
pub use motion::{is_supported, supported_ids};
pub use preview::{preview_frame, PreviewFrame};

use crate::model::{
    BlendMode, LayerTransform, MediaLayer, ShapeKind, ShapeLayer, TemplateLayer, TextLayer,
    TitleTemplate,
};
use resvg::{tiny_skia, usvg};
use std::collections::HashMap;
use std::sync::{Arc, OnceLock};

/// What a template needs that is not available locally.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateSupport {
    pub missing_blobs: Vec<crate::model::BlobRef>,
    pub unsupported_animations: Vec<String>,
    /// Effect kinds that the template renderer does not draw yet.
    pub ignored_effects: Vec<String>,
}

impl TemplateSupport {
    pub fn available(&self) -> bool {
        self.missing_blobs.is_empty()
    }
}

pub fn support(template: &TitleTemplate, assets: &dyn TemplateAssets) -> TemplateSupport {
    let mut report = TemplateSupport::default();
    for blob in template.blobs() {
        if assets.blob(&blob.sha256, &blob.ext).is_none() && !report.missing_blobs.contains(&blob) {
            report.missing_blobs.push(blob);
        }
    }
    for layer in &template.layers {
        if let TemplateLayer::Text(text) = layer {
            let ids = [&text.in_anim, &text.out_anim].into_iter().flatten();
            for anim in ids.filter(|a| !is_supported(&a.id)) {
                push_unique(&mut report.unsupported_animations, &anim.id);
            }
        }
        for effect in &layer.common().effects {
            push_unique(&mut report.ignored_effects, &effect.kind);
        }
    }
    report
}

fn push_unique(list: &mut Vec<String>, value: &str) {
    if !list.iter().any(|item| item == value) {
        list.push(value.to_string());
    }
}

/// Template time for a clip-local time when the clip length differs from the template.
/// Longer clips hold the middle of the template so the intro and outro keep their speed;
/// shorter clips play the whole template faster.
pub fn template_time(template_duration: f64, clip_seconds: f64, local: f64) -> f64 {
    let local = local.clamp(0., clip_seconds.max(0.));
    if clip_seconds <= 0. || template_duration <= 0. {
        return 0.;
    }
    if clip_seconds < template_duration {
        return local * template_duration / clip_seconds;
    }
    let half = template_duration / 2.;
    if local < half {
        local
    } else if local > clip_seconds - half {
        template_duration - (clip_seconds - local)
    } else {
        half
    }
}

/// Scans the system fonts ahead of the first title render (call from a background thread).
pub fn warm_fonts() {
    let _ = system_fonts();
}
/// Installed system fonts, scanned once per process (the scan reads every font file).
pub(crate) fn system_fonts() -> &'static usvg::fontdb::Database {
    static FONTS: OnceLock<usvg::fontdb::Database> = OnceLock::new();
    FONTS.get_or_init(|| {
        let mut db = usvg::fontdb::Database::new();
        db.load_system_fonts();
        db.set_sans_serif_family("Segoe UI");
        db
    })
}

/// System fonts plus every installed font the template ships.
fn template_fonts(template: &TitleTemplate, assets: &dyn TemplateAssets) -> usvg::fontdb::Database {
    let mut db = system_fonts().clone();
    for font in &template.fonts {
        if let Some(path) = assets.blob(&font.sha256, &font.ext) {
            let _ = db.load_font_file(path);
        }
    }
    db
}

/// Maps template-canvas coordinates into an output frame, letterboxed and centered.
#[derive(Clone, Copy)]
struct Viewport {
    scale: f32,
    offset: (f32, f32),
}

impl Viewport {
    fn new(template: &TitleTemplate, size: (u32, u32)) -> Self {
        let (cw, ch) = (template.canvas.width as f32, template.canvas.height as f32);
        let scale = (size.0 as f32 / cw).min(size.1 as f32 / ch);
        let offset = (
            (size.0 as f32 - cw * scale) / 2.,
            (size.1 as f32 - ch * scale) / 2.,
        );
        Self { scale, offset }
    }
    fn transform(&self) -> tiny_skia::Transform {
        tiny_skia::Transform::from_row(self.scale, 0., 0., self.scale, self.offset.0, self.offset.1)
    }
}

/// Places content centered on `center` at the layer anchor with rotation and scale.
fn layer_matrix(
    template: &TitleTemplate,
    tr: &LayerTransform,
    center: (f64, f64),
) -> tiny_skia::Transform {
    let anchor_x = (tr.x * template.canvas.width as f64) as f32;
    let anchor_y = (tr.y * template.canvas.height as f64) as f32;
    tiny_skia::Transform::from_translate(anchor_x, anchor_y)
        .pre_concat(tiny_skia::Transform::from_rotate(tr.rotation as f32))
        .pre_concat(tiny_skia::Transform::from_scale(
            tr.scale_x as f32,
            tr.scale_y as f32,
        ))
        .pre_concat(tiny_skia::Transform::from_translate(
            -center.0 as f32,
            -center.1 as f32,
        ))
}

fn svg_matrix(m: tiny_skia::Transform) -> String {
    format!(
        "matrix({} {} {} {} {} {})",
        m.sx, m.ky, m.kx, m.sy, m.tx, m.ty
    )
}

fn blend(mode: BlendMode) -> tiny_skia::BlendMode {
    match mode {
        BlendMode::Normal => tiny_skia::BlendMode::SourceOver,
        BlendMode::Screen => tiny_skia::BlendMode::Screen,
        BlendMode::Add => tiny_skia::BlendMode::Plus,
        BlendMode::Multiply => tiny_skia::BlendMode::Multiply,
    }
}

fn shape_markup(shape: &ShapeLayer) -> String {
    let (w, h) = (shape.width, shape.height);
    let stroke = shape.stroke.as_ref().map_or(String::new(), |s| {
        format!(
            " stroke='{}' stroke-width='{}' stroke-opacity='{}'",
            s.color, s.width, s.opacity
        )
    });
    let paint = format!(
        "fill='{}' fill-opacity='{}'{stroke}",
        shape.fill, shape.fill_opacity
    );
    match shape.shape {
        ShapeKind::Rect => format!(
            "<rect x='{}' y='{}' width='{w}' height='{h}' rx='{}' {paint}/>",
            -w / 2.,
            -h / 2.,
            shape.corner_radius
        ),
        ShapeKind::Ellipse => format!(
            "<ellipse cx='0' cy='0' rx='{}' ry='{}' {paint}/>",
            w / 2.,
            h / 2.
        ),
    }
}

/// Renders frames of one template; keeps shaped text and decoded media between frames.
pub struct TemplateRenderer<'a> {
    template: &'a TitleTemplate,
    extra_motion: Option<(String, f64, f64)>,
    assets: &'a dyn TemplateAssets,
    options: usvg::Options<'static>,
    layouts: HashMap<usize, (String, text::Layout)>,
    media: Option<media::MediaDecoder>,
}

impl<'a> TemplateRenderer<'a> {
    /// `media: None` leaves media layers undrawn (for example, without FFmpeg).
    pub fn new(
        template: &'a TitleTemplate,
        assets: &'a dyn TemplateAssets,
        media: Option<MediaSettings>,
    ) -> Self {
        let options = usvg::Options {
            fontdb: Arc::new(template_fonts(template, assets)),
            ..Default::default()
        };
        Self {
            template,
            assets,
            options,
            layouts: HashMap::new(),
            extra_motion: None,
            media: media.map(media::MediaDecoder::new),
        }
    }

    /// Premultiplied frame at template time `t` and output `size`.
    pub fn render(&mut self, t: f64, size: (u32, u32)) -> Result<tiny_skia::Pixmap, String> {
        let mut frame =
            tiny_skia::Pixmap::new(size.0, size.1).ok_or("Invalid title frame size.")?;
        let viewport = Viewport::new(self.template, size);
        for index in 0..self.template.layers.len() {
            let layer = &self.template.layers[index];
            let common = layer.common();
            if t < common.start || t >= common.end {
                continue;
            }
            let tr = transform_at(&common.transform, &common.keyframes, t);
            if tr.opacity <= 0. {
                continue;
            }
            let paint = tiny_skia::PixmapPaint {
                opacity: tr.opacity as f32,
                blend_mode: blend(common.blend),
                quality: tiny_skia::FilterQuality::Bilinear,
            };
            let request = LayerRequest {
                index,
                t,
                tr: &tr,
                viewport,
                size,
                paint,
            };
            self.draw_layer(&mut frame, &request)?;
        }
        Ok(frame)
    }

    fn draw_layer(
        &mut self,
        frame: &mut tiny_skia::Pixmap,
        request: &LayerRequest<'_>,
    ) -> Result<(), String> {
        let template = self.template;
        match &template.layers[request.index] {
            TemplateLayer::Text(layer) => {
                let content = self.text_content(request.index, layer, request.t)?;
                self.draw_svg(frame, request, content)
            }
            TemplateLayer::Shape(shape) => {
                let content = (shape_markup(shape), (0., 0.));
                self.draw_svg(frame, request, content)
            }
            TemplateLayer::Media(layer) => self.draw_media(frame, request, layer),
        }
    }

    /// SVG content for a text layer and the point it is centered on.
    fn text_content(
        &mut self,
        index: usize,
        layer: &TextLayer,
        t: f64,
    ) -> Result<(String, (f64, f64)), String> {
        let shown = self.template.layer_text(layer);
        let slot = layer
            .slot
            .as_deref()
            .and_then(|id| self.template.slot_text(id));
        if self
            .layouts
            .get(&index)
            .is_none_or(|(text, _)| *text != shown)
        {
            let mut layout = text::layout(layer, slot, &self.options)?;
            layout.textures = layer
                .runs
                .iter()
                .map(|run| {
                    let image = &run.texture.as_ref()?.image;
                    let path = self.assets.blob(&image.sha256, &image.ext)?;
                    Some(path.to_string_lossy().into_owned())
                })
                .collect();
            self.layouts.insert(index, (shown, layout));
        }
        let (_, layout) = &self.layouts[&index];
        let mut reveal = text::Reveal::at(layer, t);
        if let Some((id, amount, duration)) = &self.extra_motion {
            reveal.add(id, *amount, *duration);
        }
        let body = if reveal.per_character() {
            text::animated_markup(layer, layout, &reveal)
        } else {
            text::static_markup(layer, layout)
        };
        let body = blocks::wrap(body, &reveal.blocks, text::block_area(layer, layout));
        Ok((
            format!("{}{body}", paint::defs(layer, layout)),
            layout.center(),
        ))
    }

    fn draw_svg(
        &self,
        frame: &mut tiny_skia::Pixmap,
        request: &LayerRequest<'_>,
        (content, center): (String, (f64, f64)),
    ) -> Result<(), String> {
        let matrix = request.viewport.transform().pre_concat(layer_matrix(
            self.template,
            request.tr,
            center,
        ));
        let (w, h) = request.size;
        let svg = format!(
            "<svg xmlns='http://www.w3.org/2000/svg' width='{w}' height='{h}'><g transform='{}'>{content}</g></svg>",
            svg_matrix(matrix)
        );
        let tree = usvg::Tree::from_str(&svg, &self.options).map_err(|e| e.to_string())?;
        let mut layer = tiny_skia::Pixmap::new(w, h).ok_or("Invalid title frame size.")?;
        resvg::render(&tree, tiny_skia::Transform::identity(), &mut layer.as_mut());
        frame.draw_pixmap(
            0,
            0,
            layer.as_ref(),
            &request.paint,
            tiny_skia::Transform::identity(),
            None,
        );
        Ok(())
    }

    fn draw_media(
        &mut self,
        frame: &mut tiny_skia::Pixmap,
        request: &LayerRequest<'_>,
        layer: &MediaLayer,
    ) -> Result<(), String> {
        let Some(video) = self.assets.blob(&layer.video.sha256, &layer.video.ext) else {
            return Ok(());
        };
        let alpha = match &layer.alpha {
            Some(blob) => match self.assets.blob(&blob.sha256, &blob.ext) {
                Some(path) => Some(path),
                None => return Ok(()),
            },
            None => None,
        };
        let geometry = MediaGeometry::new(self.template, layer, request);
        let Some(decoder) = self.media.as_mut() else {
            return Ok(());
        };
        let frame_request = media::FrameRequest {
            layer_index: request.index,
            layer,
            video,
            alpha,
            local: request.t - layer.common.start,
            fps: self.template.canvas.fps,
            size: geometry.decoded,
        };
        if let Some(pixels) = decoder.frame(&frame_request)? {
            frame.draw_pixmap(0, 0, pixels.as_ref(), &request.paint, geometry.matrix, None);
        }
        Ok(())
    }
}

struct LayerRequest<'a> {
    index: usize,
    t: f64,
    tr: &'a LayerTransform,
    viewport: Viewport,
    size: (u32, u32),
    /// Layer opacity and blend mode used when compositing onto the frame.
    paint: tiny_skia::PixmapPaint,
}

/// Media is fitted inside the canvas, decoded at its output size, then placed by the layer.
struct MediaGeometry {
    decoded: (u32, u32),
    matrix: tiny_skia::Transform,
}

impl MediaGeometry {
    fn new(template: &TitleTemplate, layer: &MediaLayer, request: &LayerRequest<'_>) -> Self {
        let canvas = (template.canvas.width as f64, template.canvas.height as f64);
        let native = (layer.width.max(1) as f64, layer.height.max(1) as f64);
        let fit = (canvas.0 / native.0).min(canvas.1 / native.1);
        let output = request.viewport.scale as f64;
        let even = |v: f64| (((v * fit * output) / 2.).round() as u32 * 2).clamp(2, 8192);
        let decoded = (even(native.0), even(native.1));
        let per_pixel = (native.0 * fit / decoded.0 as f64) as f32;
        let center = (decoded.0 as f64 / 2., decoded.1 as f64 / 2.);
        let matrix = request
            .viewport
            .transform()
            .pre_concat(layer_matrix(template, request.tr, (0., 0.)))
            .pre_concat(tiny_skia::Transform::from_scale(per_pixel, per_pixel))
            .pre_concat(tiny_skia::Transform::from_translate(
                -center.0 as f32,
                -center.1 as f32,
            ));
        Self { decoded, matrix }
    }
}

/// Straight-alpha RGBA bytes of one frame. Media layers decode only when `assets` names FFmpeg.
pub fn render_frame(
    template: &TitleTemplate,
    t: f64,
    size: (u32, u32),
    assets: &dyn TemplateAssets,
) -> Result<Vec<u8>, String> {
    let media = assets.ffmpeg().map(|ffmpeg| MediaSettings {
        ffmpeg,
        cancel: Default::default(),
        window_frames: 1,
    });
    let mut renderer = TemplateRenderer::new(template, assets, media);
    Ok(straight_rgba(&renderer.render(t, size)?))
}

/// Converts tiny-skia's premultiplied pixels to straight RGBA.
pub fn straight_rgba(pixmap: &tiny_skia::Pixmap) -> Vec<u8> {
    pixmap
        .pixels()
        .iter()
        .flat_map(|px| {
            let c = px.demultiply();
            [c.red(), c.green(), c.blue(), c.alpha()]
        })
        .collect()
}
