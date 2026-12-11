//! Resolves and persists the external content pack location. The pack itself
//! is installed in the core crate so preview IPC and native rendering share it.
use cutline_core::content_pack::{self, ContentPack, RootSource};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

const SETTING_FILE: &str = "content-pack.json";
/// Blobs already verified for the current pack root, kept in the local cache folder.
const VERIFIED_RECORD_FILE: &str = "pack-verified.json";

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ContentPackSetting {
    root: Option<PathBuf>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ContentPackStatus {
    pub(crate) root: String,
    pub(crate) available: bool,
    pub(crate) source: RootSource,
}

static STATUS: Mutex<Option<ContentPackStatus>> = Mutex::new(None);

fn read_setting(data: &Path) -> ContentPackSetting {
    fs::read(data.join(SETTING_FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Opens the pack from the environment, persisted setting or default location.
/// An unusable location leaves the pack unavailable instead of failing startup.
/// Verified blobs are remembered in the cache folder so later sessions skip hashing them.
pub(crate) fn initialize(data: &Path, cache: &Path) -> ContentPackStatus {
    let setting = read_setting(data);
    let (root, source) = content_pack::resolve_root(setting.root.as_deref());
    let pack = ContentPack::open(&root)
        .unwrap_or_else(|_| ContentPack::unavailable(&root))
        .with_verified_record(cache.join(VERIFIED_RECORD_FILE));
    let status = ContentPackStatus {
        root: root.to_string_lossy().into_owned(),
        available: pack.available(),
        source,
    };
    content_pack::install(pack);
    if let Ok(mut current) = STATUS.lock() {
        *current = Some(status.clone());
    }
    status
}

/// Persists a chosen location (or clears it) and reopens the pack.
pub(crate) fn choose(
    data: &Path,
    cache: &Path,
    root: Option<String>,
) -> Result<ContentPackStatus, String> {
    let root = root
        .map(PathBuf::from)
        .filter(|p| !p.as_os_str().is_empty());
    if let Some(path) = &root {
        ContentPack::open(path)?;
    }
    let bytes = serde_json::to_vec(&ContentPackSetting { root }).map_err(|e| e.to_string())?;
    cutline_core::model::atomic_write(&data.join(SETTING_FILE), &bytes)?;
    Ok(initialize(data, cache))
}

pub(crate) fn status(data: &Path, cache: &Path) -> ContentPackStatus {
    let current = STATUS.lock().ok().and_then(|status| status.clone());
    current.unwrap_or_else(|| initialize(data, cache))
}
