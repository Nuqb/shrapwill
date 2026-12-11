//! Original GPU recipes: the compiled-in manifests plus recipes listed by the installed
//! content pack (`effects`, `overlays` and `transitions` manifests). Compiled-in recipes
//! take precedence. Pack recipes reference media as `{sha256, ext}` blobs that are resolved
//! only when a recipe is rendered.
use crate::content_pack::{self, ContentPack};
use serde::Deserialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock, RwLock};

/// Content-pack manifests whose entries can carry GPU recipes (clip motions live in `motions`).
pub(crate) const RECIPE_MANIFESTS: [&str; 4] = ["effects", "overlays", "transitions", "motions"];

#[derive(Deserialize)]
pub(crate) struct OriginalShader {
    pub kind: String,
    pub status: String,
    pub body: String,
    #[serde(default)]
    pub preamble: String,
    #[serde(default)]
    pub utility: bool,
    #[serde(default)]
    pub legacy: bool,
    #[serde(default)]
    pub family: String,
    #[serde(default = "two_inputs", rename = "sceneInputs")]
    pub scene_inputs: usize,
    #[serde(default)]
    pub textures: Vec<TextureGroup>,
    #[serde(default)]
    pub passes: Vec<RenderStage>,
    #[serde(default)]
    pub analysis: String,
    #[serde(default, rename = "switchInput")]
    pub switch_input: bool,
    #[serde(default)]
    pub curves: serde_json::Value,
    /// Runtime features beyond the base recipe hosts; see [`runnable`].
    #[serde(default)]
    pub requires: Vec<String>,
}
#[derive(Deserialize)]
struct MotionPatch {
    #[serde(rename = "match")]
    signature: String,
    replacements: Vec<[String; 2]>,
}

impl OriginalShader {
    fn adapt_motion(&mut self) {
        static PATCHES: OnceLock<Vec<MotionPatch>> = OnceLock::new();
        let patches = PATCHES.get_or_init(|| {
            serde_json::from_str(include_str!(
                "../../../src/features/preview/ported/motion-patches.json"
            ))
            .expect("motion shader patches")
        });
        if let Some(patch) = patches.iter().find(|p| self.body.contains(&p.signature)) {
            for body in
                std::iter::once(&mut self.body).chain(self.passes.iter_mut().map(|p| &mut p.body))
            {
                for [before, after] in &patch.replacements {
                    *body = body.replace(before, after);
                }
            }
        }
    }
}
/// A recipe shared between lookups; pack recipes are replaced when the pack changes.
pub(crate) type Recipe = Arc<OriginalShader>;

#[derive(Deserialize, serde::Serialize)]
pub(crate) struct RenderStage {
    pub body: String,
    pub inputs: Vec<i32>,
    pub scale: Option<f64>,
    pub size: Option<Vec<u32>>,
    #[serde(default)]
    pub format: String,
    #[serde(default, rename = "largeScale")]
    pub large_scale: Option<f64>,
}
fn two_inputs() -> usize {
    2
}
/// A texture file: a compiled-in asset name or a content-pack blob reference.
#[derive(Deserialize, serde::Serialize, Clone, Debug, PartialEq)]
#[serde(untagged)]
pub(crate) enum TextureFile {
    Name(String),
    Blob { sha256: String, ext: String },
}
#[derive(Deserialize, serde::Serialize)]
pub(crate) struct TextureGroup {
    pub files: Vec<TextureFile>,
    #[serde(default)]
    pub format: String,
    #[serde(default)]
    pub width: u32,
    #[serde(default)]
    pub height: u32,
    #[serde(default)]
    pub fps: f64,
    #[serde(default, rename = "frameCount")]
    pub frame_count: u32,
    // Playback-only `browserFrames` are not read: the native renderer decodes `files`.
    #[serde(default)]
    pub timing: String,
    /// A fixed frame index.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frame: Option<i64>,
    /// `timing: "progress"`: frames advanced over the whole clip.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub span: Option<f64>,
    /// `timing: "fps"`: wrap around instead of holding the last frame.
    #[serde(default, rename = "loop", skip_serializing_if = "Option::is_none")]
    pub looping: Option<bool>,
    /// `timing: "expression"`: the frame-index expression tree, evaluated by the helper.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expression: Option<serde_json::Value>,
}

/// Runtime features (`requires`) that both the preview and the native renderer implement.
fn runtime_features() -> &'static [String] {
    static FEATURES: OnceLock<Vec<String>> = OnceLock::new();
    FEATURES.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../src/features/preview/ported/runtime-features.json"
        ))
        .expect("runtime feature list")
    })
}
/// A shader recipe whose required runtime features are all implemented.
pub(crate) fn runnable(entry: &OriginalShader) -> bool {
    entry.status == "shader"
        && entry
            .requires
            .iter()
            .all(|feature| runtime_features().contains(feature))
}

fn builtin() -> &'static HashMap<String, Recipe> {
    static ITEMS: OnceLock<HashMap<String, Recipe>> = OnceLock::new();
    ITEMS.get_or_init(|| {
        let mut entries: Vec<OriginalShader> = serde_json::from_str(include_str!(
            "../../../src/features/preview/ported/manifest.json"
        ))
        .expect("original shader manifest");
        entries.extend(
            serde_json::from_str::<Vec<OriginalShader>>(include_str!(
                "../../../src/features/preview/ported/effects-manifest.json"
            ))
            .expect("original effects manifest"),
        );
        entries.push(
            serde_json::from_str(include_str!(
                "../../../src/features/preview/ported/spatial-motion.json"
            ))
            .expect("spatial motion program"),
        );
        entries.push(
            serde_json::from_str(include_str!(
                "../../../src/features/preview/ported/letterbox.json"
            ))
            .expect("letterbox program"),
        );
        let mut items = HashMap::new();
        for mut entry in entries {
            entry.adapt_motion();
            // The first recipe of a kind wins, as with the former ordered lookup.
            items
                .entry(entry.kind.clone())
                .or_insert_with(|| Arc::new(entry));
        }
        items
    })
}

/// Pack recipes for one installed pack, identified by its `Arc`.
struct PackRecipes {
    pack: Arc<ContentPack>,
    items: HashMap<String, Recipe>,
}

fn pack_slot() -> &'static RwLock<Option<PackRecipes>> {
    static SLOT: RwLock<Option<PackRecipes>> = RwLock::new(None);
    &SLOT
}

/// Reads the recipe manifests of `pack`. Malformed entries, entries that reuse a
/// compiled-in kind and invalid identifiers are skipped individually.
fn read_pack_recipes(pack: &ContentPack) -> HashMap<String, Recipe> {
    let mut items = HashMap::new();
    for manifest in RECIPE_MANIFESTS {
        let Some(serde_json::Value::Array(entries)) = pack
            .manifest(manifest)
            .and_then(|mut value| value.get_mut("entries").map(serde_json::Value::take))
        else {
            continue;
        };
        for mut entry in entries {
            if let Some(stages) = entry
                .get_mut("editablePasses")
                .map(serde_json::Value::take)
                .filter(|s| s.is_array())
            {
                entry["passes"] = stages;
            }
            if let Some(groups) = entry
                .get_mut("editableTextures")
                .map(serde_json::Value::take)
                .filter(|v| v.is_array())
            {
                entry["textures"] = groups;
            }
            let Ok(mut recipe) = serde_json::from_value::<OriginalShader>(entry) else {
                continue;
            };
            recipe.adapt_motion();
            if content_identifier(&recipe.kind) && !builtin().contains_key(&recipe.kind) {
                items
                    .entry(recipe.kind.clone())
                    .or_insert_with(|| Arc::new(recipe));
            }
        }
    }
    items
}

fn pack_source(kind: &str) -> Option<Recipe> {
    let pack = content_pack::active()?;
    if let Some(cached) = pack_slot().read().ok()?.as_ref() {
        if Arc::ptr_eq(&cached.pack, &pack) {
            return cached.items.get(kind).cloned();
        }
    }
    let items = read_pack_recipes(&pack);
    let found = items.get(kind).cloned();
    if let Ok(mut slot) = pack_slot().write() {
        *slot = Some(PackRecipes { pack, items });
    }
    found
}

/// The recipe for `kind`: compiled-in first, then the installed content pack.
pub(crate) fn source(kind: &str) -> Option<Recipe> {
    if kind.is_empty() {
        return None;
    }
    builtin().get(kind).cloned().or_else(|| pack_source(kind))
}

/// Imported kinds were once saved with another prefix. Returns the compiled-in kind that
/// `kind` names today; other identifiers, including content-pack ones, are unchanged.
fn current_kind(kind: String) -> String {
    let Some((_, name)) = kind.split_once('_') else {
        return kind;
    };
    let current = format!("fx_{name}");
    if !builtin().contains_key(&kind) && builtin().contains_key(&current) {
        current
    } else {
        kind
    }
}
/// Reads a saved effect or filter kind.
pub(crate) fn saved_kind<'de, D: serde::Deserializer<'de>>(input: D) -> Result<String, D::Error> {
    String::deserialize(input).map(current_kind)
}

/// Identifier form used by content-pack recipes. Saved projects may name such a recipe
/// while its pack is not installed; it then loads and is shown as unavailable.
pub(crate) fn content_identifier(kind: &str) -> bool {
    !kind.is_empty()
        && kind.len() <= 64
        && kind
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}
pub(crate) fn valid_property(kind: &str, family: &str) -> bool {
    if kind.is_empty() {
        return true;
    }
    match source(kind) {
        Some(entry) => entry.family == family,
        None => content_identifier(kind),
    }
}
pub(crate) fn available_property(kind: &str, family: &str) -> bool {
    kind.is_empty()
        || source(kind)
            .is_some_and(|entry| entry.family == family && runnable(&entry) && !entry.legacy)
}
pub(crate) fn supported(kind: &str) -> bool {
    source(kind).is_some_and(|entry| runnable(&entry) && !entry.utility)
}
pub(crate) fn unavailable(kind: &str) -> bool {
    if source(kind).is_some()
        || crate::creative::motions()
            .iter()
            .any(|entry| entry.kind == kind)
    {
        return !supported(kind);
    }
    // Neither compiled in nor installed: a content-pack recipe whose pack is missing.
    missing_pack_transition(kind)
}

/// Resolves a texture file to a path for the native renderer: compiled-in names stay
/// relative (they are written beside the shader); pack blobs become verified absolute paths.
pub(crate) fn native_texture_file(
    file: &TextureFile,
    pack: Option<&ContentPack>,
) -> Result<String, String> {
    match file {
        TextureFile::Name(name) => Ok(name.clone()),
        TextureFile::Blob { sha256, ext } => pack
            .and_then(|pack| pack.blob_path(sha256, ext))
            .map(|path: PathBuf| path.to_string_lossy().into_owned())
            .ok_or_else(|| "Missing content pack media".to_string()),
    }
}

/// A transition that names neither a built-in design nor an installed recipe.
pub(crate) fn missing_pack_transition(kind: &str) -> bool {
    content_identifier(kind)
        && source(kind).is_none()
        && !crate::creative::builtin_transition(kind)
        && !crate::creative::motions()
            .iter()
            .any(|entry| entry.kind == kind)
}

/// Names of timeline clips whose effect, filter or transition needs a content-pack recipe
/// that is not installed. Export refuses these instead of rendering a different design.
pub(crate) fn missing_recipes(project: &crate::Project) -> Vec<String> {
    let mut names = vec![];
    for clip in project.tracks.iter().flat_map(|track| &track.clips) {
        let props = [&clip.props.original_effect, &clip.props.original_filter];
        let missing_property = props
            .into_iter()
            .any(|kind| !kind.is_empty() && source(kind).is_none());
        let missing_transition = clip
            .transition
            .as_ref()
            .is_some_and(|tr| missing_pack_transition(&tr.kind));
        if (missing_property || missing_transition) && !names.contains(&clip.name) {
            names.push(clip.name.clone());
        }
    }
    names
}

#[cfg(test)]
mod tests;
