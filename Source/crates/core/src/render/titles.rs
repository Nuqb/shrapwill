use super::title_template;
use super::*;
use crate::{Title, TitleTemplate};
use std::hash::{Hash, Hasher};

fn title_path(title: &Title, size: (u32, u32), dir: &Path) -> std::path::PathBuf {
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    // Include the renderer revision so cache entries never reuse a previous design.
    if title.style.starts_with("lettering-") {
        "lettering-v2".hash(&mut hash);
    }
    if title.caption.is_some() {
        "caption-wrap-v1".hash(&mut hash);
    }
    4_u32.hash(&mut hash);
    title.text.hash(&mut hash);
    title.style.hash(&mut hash);
    title.color.hash(&mut hash);
    title.font_size.to_bits().hash(&mut hash);
    // Untouched formatting keeps existing cache entries valid.
    if !title.format.is_default() {
        serde_json::to_string(&title.format)
            .unwrap_or_default()
            .hash(&mut hash);
    }
    size.hash(&mut hash);
    dir.join(format!("{:016x}.png", hash.finish()))
}

pub(super) fn rasterized_title(
    svg: &str,
    options: &resvg::usvg::Options,
) -> Result<resvg::tiny_skia::Pixmap, String> {
    let tree = resvg::usvg::Tree::from_str(svg, options).map_err(|e| e.to_string())?;
    let size = tree.size().to_int_size();
    let mut pixmap = resvg::tiny_skia::Pixmap::new(size.width(), size.height())
        .ok_or("Cannot allocate title image.")?;
    resvg::render(
        &tree,
        resvg::tiny_skia::Transform::identity(),
        &mut pixmap.as_mut(),
    );
    Ok(pixmap)
}

/// Inputs that decide where a title's still image is cached.
struct TitleCache<'a> {
    size: (u32, u32),
    dir: &'a Path,
    assets: &'a dyn title_template::TemplateAssets,
}

/// A missing image, or a layered-title poster drawn with different installed content
/// (for example before the content pack was installed), must be drawn again.
fn needs_image(title: &Title, cache: &TitleCache<'_>) -> bool {
    let Some(current) = title
        .image_path
        .as_ref()
        .filter(|path| Path::new(path).is_file())
    else {
        return true;
    };
    if title.style.starts_with("lettering-") && title.template.is_none() {
        return Path::new(current) != title_path(title, cache.size, cache.dir);
    }
    title
        .template
        .as_ref()
        .is_some_and(|template| Path::new(current) != template_path(template, cache))
}

fn template_path(template: &TitleTemplate, cache: &TitleCache<'_>) -> std::path::PathBuf {
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    "layered-title-2".hash(&mut hash);
    serde_json::to_string(template)
        .unwrap_or_default()
        .hash(&mut hash);
    cache.size.hash(&mut hash);
    title_template::support(template, cache.assets)
        .missing_blobs
        .hash(&mut hash);
    cache.assets.ffmpeg().is_some().hash(&mut hash);
    cache
        .dir
        .join(format!("template-{:016x}.png", hash.finish()))
}

/// Still poster of a layered title, used for thumbnails and as its static stand-in.
fn render_poster(
    template: &TitleTemplate,
    size: (u32, u32),
    path: &Path,
    assets: &dyn title_template::TemplateAssets,
) -> Result<(), String> {
    let media = assets.ffmpeg().map(|ffmpeg| title_template::MediaSettings {
        ffmpeg,
        cancel: Default::default(),
        window_frames: 1,
    });
    let mut renderer = title_template::TemplateRenderer::new(template, assets, media);
    let time = template.poster_time.unwrap_or(template.duration / 2.);
    let frame = renderer.render(time, size)?;
    frame.save_png(path).map_err(|e| e.to_string())
}

fn static_title(
    title: &Title,
    size: (u32, u32),
    dir: &Path,
    options: &resvg::usvg::Options<'_>,
) -> Result<std::path::PathBuf, String> {
    let path = title_path(title, size, dir);
    if !path.exists() {
        let svg = title_svg::title_svg(title, size.0, size.1);
        let pixmap = rasterized_title(&svg, options)?;
        super::title_perspective::project(pixmap, &title.format.perspective)?
            .save_png(&path)
            .map_err(|e| e.to_string())?;
    }
    Ok(path)
}

pub(super) fn system_font_options() -> resvg::usvg::Options<'static> {
    static FONTS: std::sync::OnceLock<std::sync::Arc<resvg::usvg::fontdb::Database>> =
        std::sync::OnceLock::new();
    let fontdb = FONTS.get_or_init(|| std::sync::Arc::new(title_template::system_fonts().clone()));
    resvg::usvg::Options {
        fontdb: fontdb.clone(),
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::TitlePathKind;

    #[test]
    fn title_curve_and_perspective_render_visible_text() {
        let mut title = Title {
            text: "Curve test".into(),
            style: "plain".into(),
            font_size: 130.,
            color: "#ffffff".into(),
            image_path: None,
            template: None,
            format: Default::default(),
            caption: None,
        };
        let options = system_font_options();
        let render = |title: &Title| {
            rasterized_title(&title_svg::title_svg(title, 320, 180), &options).unwrap()
        };
        let straight = render(&title);
        for kind in [
            TitlePathKind::ArchUp,
            TitlePathKind::ArchDown,
            TitlePathKind::Circle,
            TitlePathKind::Wave,
            TitlePathKind::Bezier,
        ] {
            title.format.path.kind = kind;
            let curved = render(&title);
            assert_ne!(straight.data(), curved.data(), "{kind:?}");
            assert!(
                curved.pixels().iter().any(|pixel| pixel.alpha() > 180),
                "{kind:?}"
            );
        }
        let curved = render(&title);
        title.format.perspective.enabled = true;
        title.format.perspective.y = 45.;
        title.format.perspective.strength = 70.;
        let projected =
            super::super::title_perspective::project(curved.clone(), &title.format.perspective)
                .unwrap();
        assert_ne!(curved.data(), projected.data());
        assert!(projected.pixels().iter().any(|pixel| pixel.alpha() > 180));
        title.format.glow.enabled = true;
        title.format.outline.enabled = true;
        title.format.outline.blur = 3.;
        assert_ne!(curved.data(), render(&title).data());
    }
}

/// Prepares titles with layered templates resolved from the configured content pack.
pub fn prepare_titles(p: &mut Project, cache: &Path) -> Result<(), String> {
    prepare_titles_with(p, cache, &title_template::PackAssets::active(None))
}

pub fn prepare_titles_with(
    p: &mut Project,
    cache: &Path,
    assets: &dyn title_template::TemplateAssets,
) -> Result<(), String> {
    let dir = cache.join("titles");
    let size = (p.width, p.height);
    let cache = TitleCache {
        size,
        dir: &dir,
        assets,
    };
    if !p
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .filter_map(|c| c.title.as_ref())
        .any(|title| needs_image(title, &cache))
    {
        return Ok(());
    }
    let options = system_font_options();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for title in p
        .tracks
        .iter_mut()
        .flat_map(|t| &mut t.clips)
        .filter_map(|c| c.title.as_mut())
    {
        let path = title_image(title, &cache, &options)?;
        title.image_path = Some(path.to_string_lossy().into_owned());
    }
    Ok(())
}

/// The cached still image of a title, drawn first when it is not cached yet.
fn title_image(
    title: &Title,
    cache: &TitleCache<'_>,
    options: &resvg::usvg::Options<'_>,
) -> Result<std::path::PathBuf, String> {
    let Some(template) = &title.template else {
        return static_title(title, cache.size, cache.dir, options);
    };
    let path = template_path(template, cache);
    if !path.exists() {
        render_poster(template, cache.size, &path, cache.assets)?;
    }
    Ok(path)
}
