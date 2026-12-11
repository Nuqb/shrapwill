use crate::{
    content::{self, ContentPackStatus},
    state::*,
};
use cutline_core::content_pack::{self, FontEntry};
use tauri::{Manager, State};

#[tauri::command]
pub(crate) fn content_pack_status(state: State<AppState>) -> ContentPackStatus {
    content::status(&state.data, &state.cache)
}

/// Reopens the pack at a new location and republishes the editor so layered-title posters
/// and pack presets reflect what is now installed. Project data is not changed.
#[tauri::command]
pub(crate) fn set_content_pack_root(
    app: tauri::AppHandle,
    state: State<AppState>,
    root: Option<String>,
) -> Result<ContentPackStatus, String> {
    let status = content::choose(&state.data, &state.cache, root)?;
    let mut session = state.session.lock().unwrap();
    crate::session::changed(&app, &mut session)?;
    Ok(status)
}

/// Pack reads touch the disk, so they run off the window thread.
async fn read_pack<T: Send + 'static>(
    read: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(read)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
/// The manifest's JSON text as raw bytes (empty when unavailable), so large manifests
/// are not parsed and re-serialized on their way to the interface.
pub(crate) async fn content_manifest(kind: String) -> Result<tauri::ipc::Response, String> {
    let bytes = read_pack(move || content_pack::active()?.manifest_bytes(&kind)).await?;
    Ok(tauri::ipc::Response::new(bytes.unwrap_or_default()))
}

#[tauri::command]
pub(crate) async fn content_fonts() -> Result<Vec<FontEntry>, String> {
    read_pack(|| {
        content_pack::active()
            .map(|pack| pack.fonts())
            .unwrap_or_default()
    })
    .await
}

/// Content-pack transform motions with curves sampled as export renders them.
#[tauri::command]
pub(crate) async fn content_motions() -> Result<Vec<cutline_core::render::MotionListing>, String> {
    read_pack(cutline_core::render::pack_motion_catalog).await
}

/// Covers larger than this are served from the pack directly instead of being cached.
const COVER_CACHE_LIMIT: u64 = 4 * 1024 * 1024;

/// A library cover image, copied once into the local cache after verification so
/// later views do not read (or re-hash) the content pack, which may be on a slow drive.
#[tauri::command]
pub(crate) async fn content_cover(
    app: tauri::AppHandle,
    sha256: String,
    ext: String,
) -> Result<Option<String>, String> {
    let (Some(sha256), Some(ext)) = (
        content_pack::normalize_hash(&sha256),
        content_pack::normalize_extension(&ext),
    ) else {
        return Ok(None);
    };
    let cache = app.state::<AppState>().cache.join("pack-covers");
    let path = read_pack(move || cached_cover(&cache, &sha256, &ext)).await?;
    let Some(path) = path else {
        return Ok(None);
    };
    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

fn cached_cover(cache: &std::path::Path, sha256: &str, ext: &str) -> Option<std::path::PathBuf> {
    let cached = cache.join(&sha256[..2]).join(format!("{sha256}.{ext}"));
    if cached.is_file() {
        return Some(cached);
    }
    let source = content_pack::active()?.blob_path(sha256, ext)?;
    if std::fs::metadata(&source).ok()?.len() > COVER_CACHE_LIMIT {
        return Some(source);
    }
    // Write beside the target, then rename, so a partial copy is never served.
    std::fs::create_dir_all(cached.parent()?).ok()?;
    let partial = cached.with_extension(format!("{ext}.partial"));
    if std::fs::copy(&source, &partial).is_err() || std::fs::rename(&partial, &cached).is_err() {
        let _ = std::fs::remove_file(&partial);
        return Some(source);
    }
    Some(cached)
}

/// Adds a verified library file to project media and returns its asset id.
#[tauri::command]
pub(crate) async fn add_content_media(
    app: tauri::AppHandle,
    request: crate::content_media::ContentMediaRequest,
) -> Result<crate::content_media::AddedContentMedia, String> {
    tauri::async_runtime::spawn_blocking(move || crate::content_media::add(&app, request))
        .await
        .map_err(|e| e.to_string())?
}

/// Verifies a blob and permits only that file through the asset protocol.
#[tauri::command]
pub(crate) async fn content_blob(
    app: tauri::AppHandle,
    sha256: String,
    ext: String,
) -> Result<Option<String>, String> {
    let mut paths =
        read_pack(move || allowed_blobs(&app, &[BlobReference { sha256, ext }])).await??;
    Ok(paths.pop().flatten())
}

/// Most blobs one `content_blobs` call resolves; a texture set holds a few hundred.
const BLOB_BATCH_LIMIT: usize = 2048;

#[derive(serde::Deserialize)]
pub(crate) struct BlobReference {
    sha256: String,
    ext: String,
}

/// Resolves a whole texture set in one call, in request order (`None` for blobs that are
/// unavailable). Blobs are verified one after another, which suits a pack on a hard disk
/// better than many concurrent reads.
#[tauri::command]
pub(crate) async fn content_blobs(
    app: tauri::AppHandle,
    blobs: Vec<BlobReference>,
) -> Result<Vec<Option<String>>, String> {
    if blobs.len() > BLOB_BATCH_LIMIT {
        return Err(format!(
            "At most {BLOB_BATCH_LIMIT} content files can be resolved at once."
        ));
    }
    read_pack(move || allowed_blobs(&app, &blobs)).await?
}

/// Verified paths for `blobs`, each permitted through the asset protocol as a single file.
fn allowed_blobs(
    app: &tauri::AppHandle,
    blobs: &[BlobReference],
) -> Result<Vec<Option<String>>, String> {
    let pack = content_pack::active();
    let paths: Vec<Option<String>> = blobs
        .iter()
        .map(|blob| {
            let path = pack.as_ref()?.blob_path(&blob.sha256, &blob.ext)?;
            Some(path.to_string_lossy().into_owned())
        })
        .collect();
    crate::session::allow_files(app, paths.iter().flatten())?;
    Ok(paths)
}
