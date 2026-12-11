//! Bundled split-screen templates: layouts and their generated cell images are
//! compiled into the application (`templates/`, see `template_bundle.rs`).
//! Preparing a template only reads the bundle; the editor applies it as one edit.
use crate::template_bundle;
use cutline_core::{media, MediaAsset, TemplateTrack};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

#[derive(Deserialize, Serialize)]
struct Entry {
    id: String,
    name: String,
    #[serde(flatten)]
    rest: serde_json::Map<String, Value>,
}
#[derive(Deserialize)]
struct Catalog {
    categories: Value,
    templates: Vec<Entry>,
}
#[derive(Serialize)]
pub(crate) struct TemplateLibrary {
    categories: Value,
    templates: Vec<Entry>,
}
#[derive(Deserialize)]
struct TemplateMedia {
    key: String,
    file: String,
    #[serde(default)]
    slot: bool,
    name: String,
}
#[derive(Deserialize)]
struct Variant {
    width: u32,
    height: u32,
    layers: Vec<TemplateTrack>,
}
#[derive(Deserialize)]
struct TemplateFile {
    media: Vec<TemplateMedia>,
    variants: Vec<Variant>,
}
/// Everything the `insert_template` edit needs except its start frame.
#[derive(Serialize)]
pub(crate) struct PreparedTemplate {
    pub(crate) name: String,
    pub(crate) assets: Vec<MediaAsset>,
    pub(crate) layers: Vec<TemplateTrack>,
    /// Clips to retime after insertion, with their speed-ramp points.
    retimes: Vec<Retime>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Retime {
    clip_id: String,
    points: Vec<[f64; 2]>,
}

fn catalog() -> Result<Catalog, String> {
    serde_json::from_str(template_bundle::CATALOG)
        .map_err(|e| format!("The template catalog could not be read: {e}"))
}

pub(crate) fn library() -> Result<TemplateLibrary, String> {
    let catalog = catalog()?;
    Ok(TemplateLibrary {
        categories: catalog.categories,
        templates: catalog.templates,
    })
}

/// Writes a bundled media file into the cache once and returns its path.
fn bundled_file(cache: &Path, file: &str) -> Result<Option<PathBuf>, String> {
    let Some(bytes) = template_bundle::media(file) else {
        return Ok(None);
    };
    let path = cache.join("templates").join(file);
    if fs::metadata(&path).map(|m| m.len()).ok() != Some(bytes.len() as u64) {
        fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
        fs::write(&path, bytes).map_err(|e| e.to_string())?;
    }
    Ok(Some(path))
}

/// Picks the layout whose aspect ratio is closest to the project's.
fn variant_for(variants: Vec<Variant>, width: u32, height: u32) -> Option<Variant> {
    let ratio = |w: u32, h: u32| (f64::from(w.max(1)) / f64::from(h.max(1))).ln();
    let target = ratio(width, height);
    variants.into_iter().min_by(|a, b| {
        let da = (ratio(a.width, a.height) - target).abs();
        let db = (ratio(b.width, b.height) - target).abs();
        da.total_cmp(&db)
    })
}

pub(crate) fn prepare(
    ffprobe: &Path,
    cache: &Path,
    id: &str,
    (width, height): (u32, u32),
) -> Result<PreparedTemplate, String> {
    let entry = catalog()?
        .templates
        .into_iter()
        .find(|t| t.id == id)
        .ok_or("This template is not in the library.")?;
    let layout = template_bundle::layout(&entry.id).ok_or("This template's layout is missing.")?;
    let template: TemplateFile = serde_json::from_str(layout).map_err(|e| e.to_string())?;
    let mut variant =
        variant_for(template.variants, width, height).ok_or("This template has no layout.")?;
    let cancel: media::Cancel = Default::default();
    let mut assets = vec![];
    let mut ids = HashMap::new();
    for item in &template.media {
        let used = variant
            .layers
            .iter()
            .flat_map(|l| &l.clips)
            .any(|c| c.media.as_deref() == Some(item.key.as_str()));
        if !used {
            continue;
        }
        let Some(path) = bundled_file(cache, &item.file)? else {
            continue;
        };
        let mut asset = media::probe(ffprobe, &path, &cancel)?;
        if item.slot {
            asset.name = item.name.clone();
        }
        ids.insert(item.key.clone(), asset.id.clone());
        assets.push(asset);
    }
    // Clips whose media is unavailable keep no ID and are skipped by the edit.
    for clip in variant.layers.iter_mut().flat_map(|l| &mut l.clips) {
        clip.media = clip.media.take().and_then(|key| ids.get(&key).cloned());
    }
    // Speed ramps are rendered by the normal retiming path once the clips exist.
    let mut retimes = vec![];
    for clip in variant.layers.iter_mut().flat_map(|l| &mut l.clips) {
        if let (Some(speed), Some(_)) = (&clip.speed, &clip.media) {
            let id = cutline_core::model::id();
            retimes.push(Retime {
                clip_id: id.clone(),
                points: speed.points.clone(),
            });
            clip.id = Some(id);
        }
    }
    Ok(PreparedTemplate {
        name: entry.name,
        assets,
        layers: variant.layers,
        retimes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn variant(width: u32, height: u32) -> Variant {
        Variant {
            width,
            height,
            layers: vec![],
        }
    }
    #[test]
    fn every_bundled_template_has_its_layout_and_media() {
        let catalog = catalog().unwrap();
        assert!(!catalog.templates.is_empty());
        for entry in &catalog.templates {
            let layout = template_bundle::layout(&entry.id).expect(&entry.id);
            let template: TemplateFile = serde_json::from_str(layout).expect(&entry.id);
            assert!(!template.variants.is_empty(), "{}", entry.id);
            for clip in template
                .variants
                .iter()
                .flat_map(|v| &v.layers)
                .flat_map(|l| &l.clips)
            {
                if let Some(mask) = &clip.mask {
                    mask.validate()
                        .unwrap_or_else(|e| panic!("{}: {e}", entry.id));
                }
            }
            for item in &template.media {
                assert!(
                    template_bundle::media(&item.file).is_some(),
                    "{}",
                    item.file
                );
            }
        }
    }
    #[test]
    fn picks_the_layout_closest_to_the_project_shape() {
        let pick = |w, h| {
            variant_for(vec![variant(1920, 1080), variant(1080, 1920)], w, h).map(|v| v.width)
        };
        assert_eq!(pick(1280, 720), Some(1920));
        assert_eq!(pick(1080, 1350), Some(1080));
        assert_eq!(pick(1080, 1920), Some(1080));
    }
}
