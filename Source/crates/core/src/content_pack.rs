//! External content pack: content-addressed media and JSON manifests stored
//! outside the executable. A missing pack or blob only makes dependent presets
//! unavailable; lookups never accept project-supplied paths.
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock, RwLock},
};

mod record;
mod verified;
use record::VerifiedRecord;
use verified::VerifiedHashes;

/// Pack location used when neither the environment nor a setting overrides it.
pub const DEFAULT_ROOT: &str = "H:/Video Editing/Shrapwill Content";
/// Environment variable that takes precedence over the persisted setting.
pub const ROOT_VARIABLE: &str = "SHRAPWILL_CONTENT_PACK";
/// Manifest kinds stored as `<root>/manifests/<kind>.json`.
pub const MANIFEST_KINDS: [&str; 7] = [
    "titles",
    "effects",
    "transitions",
    "overlays",
    "motions",
    "audio",
    "media",
];
const MANIFEST_VERSION: u64 = 1;
const MANIFEST_BYTE_LIMIT: u64 = 64 * 1024 * 1024;
const MAX_EXTENSION_LENGTH: usize = 8;

/// One entry of `<root>/manifests/fonts.json`; the font file is a normal blob.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FontEntry {
    pub family: String,
    pub style: String,
    pub weight: u32,
    pub sha256: String,
    pub ext: String,
}

/// Where the active pack root came from, reported to the interface.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RootSource {
    Environment,
    Setting,
    Default,
}

pub struct ContentPack {
    root: PathBuf,
    available: bool,
    verified: Arc<Mutex<VerifiedHashes>>,
    record: Option<VerifiedRecord>,
}

impl ContentPack {
    /// Opens a pack. A missing root is not an error: the pack is unavailable.
    pub fn open(root: impl Into<PathBuf>) -> Result<Self, String> {
        let root = root.into();
        let available = match fs::metadata(&root) {
            Ok(meta) if meta.is_dir() => true,
            Ok(_) => return Err("The content pack location is not a folder.".into()),
            Err(_) => false,
        };
        let mut pack = Self::unavailable(root);
        pack.available = available;
        Ok(pack)
    }
    /// A pack that resolves nothing, used when its location cannot be opened.
    pub fn unavailable(root: impl Into<PathBuf>) -> Self {
        Self {
            root: root.into(),
            available: false,
            verified: Arc::default(),
            record: None,
        }
    }
    /// Keeps verified blobs in `file` across sessions. The record is read before the
    /// first lookup and ignored when it was written for another pack root; a blob whose
    /// size or modification time changed since is hashed again.
    pub fn with_verified_record(mut self, file: impl Into<PathBuf>) -> Self {
        let root = self.root.to_string_lossy().into_owned();
        self.record = Some(VerifiedRecord::new(file.into(), root));
        self
    }
    /// Writes unsaved verifications now instead of after the usual short delay.
    pub fn save_verified_record(&self) {
        if let Some(record) = &self.record {
            record.load_once(&self.verified);
            record.save_now(&self.verified);
        }
    }
    pub fn root(&self) -> &Path {
        &self.root
    }
    pub fn available(&self) -> bool {
        self.available
    }

    /// Resolves a verified blob. Invalid names, files outside the pack, missing
    /// files and content that does not match its hash all return `None`.
    pub fn blob_path(&self, sha256: &str, ext: &str) -> Option<PathBuf> {
        if !self.available {
            return None;
        }
        let (sha256, ext) = (normalize_hash(sha256)?, normalize_extension(ext)?);
        let file = self
            .root
            .join("content")
            .join(&sha256[..2])
            .join(format!("{sha256}.{ext}"));
        let file = contained(&self.root, &file)?;
        let meta = fs::metadata(&file).ok().filter(|meta| meta.is_file())?;
        let key = format!("{sha256}.{ext}");
        if let Some(record) = &self.record {
            record.load_once(&self.verified);
        }
        if self.verified.lock().ok()?.contains(&key, &meta) {
            return Some(file);
        }
        // Hash without holding the lock so other blobs resolve in parallel.
        if file_hash(&file)? != sha256 {
            return None;
        }
        self.verified.lock().ok()?.insert(key, &meta);
        if let Some(record) = &self.record {
            record.schedule_save(&self.verified);
        }
        Some(file)
    }

    /// Resolves a `<sha256>.<ext>` name as used by generated texture recipes.
    pub fn blob_by_name(&self, name: &str) -> Option<PathBuf> {
        let (sha256, ext) = name.split_once('.')?;
        self.blob_path(sha256, ext)
    }

    /// Reads `<root>/manifests/<kind>.json` when it is a version 1 manifest.
    pub fn manifest(&self, kind: &str) -> Option<serde_json::Value> {
        if !MANIFEST_KINDS.contains(&kind) {
            return None;
        }
        let value = self.read_manifest_file(kind)?;
        let valid = value.get("version").and_then(|v| v.as_u64()) == Some(MANIFEST_VERSION)
            && value.get("entries").is_some_and(|e| e.is_array());
        valid.then_some(value)
    }

    /// The manifest file's bytes, after a header check that does not build a JSON tree;
    /// the interface parses the text once.
    pub fn manifest_bytes(&self, kind: &str) -> Option<Vec<u8>> {
        #[derive(serde::Deserialize)]
        struct Header {
            version: u64,
            #[allow(dead_code)]
            entries: Vec<serde::de::IgnoredAny>,
        }
        if !MANIFEST_KINDS.contains(&kind) || !self.available {
            return None;
        }
        let file = self.root.join("manifests").join(format!("{kind}.json"));
        let file = contained(&self.root, &file)?;
        let meta = fs::metadata(&file).ok()?;
        if !meta.is_file() || meta.len() > MANIFEST_BYTE_LIMIT {
            return None;
        }
        let mut bytes = fs::read(file).ok()?;
        if bytes.starts_with(&[0xef, 0xbb, 0xbf]) {
            bytes.drain(..3);
        }
        let header: Header = serde_json::from_slice(&bytes).ok()?;
        (header.version == MANIFEST_VERSION).then_some(bytes)
    }

    /// Lists valid font records; malformed entries are skipped individually.
    pub fn fonts(&self) -> Vec<FontEntry> {
        let entries = match self.read_manifest_file("fonts") {
            Some(serde_json::Value::Array(entries)) => entries,
            Some(serde_json::Value::Object(mut map)) => match map.remove("entries") {
                Some(serde_json::Value::Array(entries)) => entries,
                _ => return Vec::new(),
            },
            _ => return Vec::new(),
        };
        entries
            .into_iter()
            .filter_map(|entry| serde_json::from_value::<FontEntry>(entry).ok())
            .filter(|font| {
                normalize_hash(&font.sha256).is_some() && normalize_extension(&font.ext).is_some()
            })
            .collect()
    }

    fn read_manifest_file(&self, name: &str) -> Option<serde_json::Value> {
        if !self.available {
            return None;
        }
        let file = self.root.join("manifests").join(format!("{name}.json"));
        let file = contained(&self.root, &file)?;
        let meta = fs::metadata(&file).ok()?;
        if !meta.is_file() || meta.len() > MANIFEST_BYTE_LIMIT {
            return None;
        }
        let text = fs::read_to_string(file).ok()?;
        serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()
    }
}

/// Pack root precedence: environment variable, persisted setting, default.
pub fn resolve_root(setting: Option<&Path>) -> (PathBuf, RootSource) {
    if let Some(value) = std::env::var_os(ROOT_VARIABLE).filter(|v| !v.is_empty()) {
        return (PathBuf::from(value), RootSource::Environment);
    }
    match setting.filter(|path| !path.as_os_str().is_empty()) {
        Some(path) => (path.to_path_buf(), RootSource::Setting),
        None => (PathBuf::from(DEFAULT_ROOT), RootSource::Default),
    }
}

fn active_slot() -> &'static RwLock<Option<Arc<ContentPack>>> {
    static ACTIVE: OnceLock<RwLock<Option<Arc<ContentPack>>>> = OnceLock::new();
    ACTIVE.get_or_init(|| RwLock::new(None))
}

/// Replaces the process-wide pack used by native rendering lookups.
pub fn install(pack: ContentPack) -> Arc<ContentPack> {
    let pack = Arc::new(pack);
    if let Ok(mut slot) = active_slot().write() {
        *slot = Some(pack.clone());
    }
    pack
}

/// The installed pack, or one opened from the environment/default location.
pub fn active() -> Option<Arc<ContentPack>> {
    if let Some(pack) = active_slot().read().ok()?.clone() {
        return Some(pack);
    }
    let (root, _) = resolve_root(None);
    ContentPack::open(root).ok().map(install)
}

/// Lowercase 64-digit hexadecimal SHA-256, or `None`.
pub fn normalize_hash(sha256: &str) -> Option<String> {
    let valid = sha256.len() == 64 && sha256.bytes().all(|b| b.is_ascii_hexdigit());
    valid.then(|| sha256.to_ascii_lowercase())
}

/// Lowercase alphanumeric extension without a leading dot, or `None`.
pub fn normalize_extension(ext: &str) -> Option<String> {
    let ext = ext.strip_prefix('.').unwrap_or(ext);
    let valid = !ext.is_empty()
        && ext.len() <= MAX_EXTENSION_LENGTH
        && ext.bytes().all(|b| b.is_ascii_alphanumeric());
    valid.then(|| ext.to_ascii_lowercase())
}

/// Whether `name` is an already normalized `<sha256>.<ext>` blob name.
fn blob_name_is_valid(name: &str) -> bool {
    name.split_once('.').is_some_and(|(sha256, ext)| {
        normalize_hash(sha256).as_deref() == Some(sha256)
            && normalize_extension(ext).as_deref() == Some(ext)
    })
}

/// Returns the canonical file path only when it stays inside the pack root,
/// so links or junctions inside the pack cannot redirect lookups elsewhere.
fn contained(root: &Path, file: &Path) -> Option<PathBuf> {
    let root = fs::canonicalize(root).ok()?;
    let file = fs::canonicalize(file).ok()?;
    file.starts_with(&root).then_some(file)
}

fn file_hash(file: &Path) -> Option<String> {
    use sha2::{Digest, Sha256};
    use std::io::Read;
    let mut input = fs::File::open(file).ok()?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        let count = input.read(&mut buffer).ok()?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    let digest = hasher.finalize();
    Some(digest.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[cfg(test)]
mod tests;
