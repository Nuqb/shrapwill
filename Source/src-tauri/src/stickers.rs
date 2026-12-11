//! Local sticker library: original sticker media and its catalog in `Stickers/`.
use crate::libraries::{contained, read_json, Library};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::Manager;

const LIBRARY: Library = Library {
    folder: "Stickers",
    catalog: "stickers.json",
    override_var: "SHRAPWILL_STICKERS",
};

#[derive(Deserialize, Serialize)]
pub(crate) struct Sticker {
    id: String,
    name: String,
    categories: Vec<String>,
    file: String,
    #[serde(default)]
    thumbnail: Option<String>,
    kind: String,
}
#[derive(Deserialize)]
struct Catalog {
    categories: Value,
    stickers: Vec<Sticker>,
}
#[derive(Serialize)]
pub(crate) struct StickerLibrary {
    root: String,
    categories: Value,
    stickers: Vec<Sticker>,
}

pub(crate) fn library(app: &tauri::AppHandle) -> Result<Option<StickerLibrary>, String> {
    let Some(root) = LIBRARY.root() else {
        return Ok(None);
    };
    let catalog: Catalog = read_json(&root.join(LIBRARY.catalog))?;
    app.asset_protocol_scope()
        .allow_directory(&root, true)
        .map_err(|e| e.to_string())?;
    Ok(Some(StickerLibrary {
        root: root.to_string_lossy().into_owned(),
        categories: catalog.categories,
        stickers: catalog.stickers,
    }))
}

pub(crate) fn sticker_file(id: &str) -> Result<std::path::PathBuf, String> {
    let root = LIBRARY
        .root()
        .ok_or("The sticker library is not installed.")?;
    let catalog: Catalog = read_json(&root.join(LIBRARY.catalog))?;
    let sticker = catalog
        .stickers
        .iter()
        .find(|sticker| sticker.id == id)
        .ok_or("This sticker is not in the library.")?;
    contained(&root, &sticker.file).ok_or_else(|| "This sticker's file is missing.".into())
}
