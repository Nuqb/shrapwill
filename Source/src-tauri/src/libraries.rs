//! Shared lookup for large local content libraries (stickers, templates) that are
//! installed as folders beside the application rather than embedded in it.
use serde::de::DeserializeOwned;
use std::{
    fs,
    path::{Path, PathBuf},
};

const MAX_JSON_BYTES: u64 = 32 * 1024 * 1024;

/// A library folder name, its catalog file and the environment override.
pub(crate) struct Library {
    pub folder: &'static str,
    pub catalog: &'static str,
    pub override_var: &'static str,
}

impl Library {
    /// Looks beside the executable and its parents, so a delivered `App/<folder>`
    /// is found by installed, portable and development builds alike.
    pub(crate) fn root(&self) -> Option<PathBuf> {
        if let Some(root) = std::env::var_os(self.override_var).map(PathBuf::from) {
            return root.join(self.catalog).is_file().then_some(root);
        }
        let exe = std::env::current_exe().ok()?;
        exe.ancestors().skip(1).take(5).find_map(|dir| {
            [dir.join(self.folder), dir.join("App").join(self.folder)]
                .into_iter()
                .find(|root| root.join(self.catalog).is_file())
        })
    }
}

/// Reads a bounded JSON file from a library.
pub(crate) fn read_json<T: DeserializeOwned>(file: &Path) -> Result<T, String> {
    let size = fs::metadata(file).map_err(|e| e.to_string())?.len();
    if size > MAX_JSON_BYTES {
        return Err("The library catalog is too large to read.".into());
    }
    let text = fs::read_to_string(file).map_err(|e| e.to_string())?;
    serde_json::from_str(text.trim_start_matches('\u{feff}'))
        .map_err(|e| format!("The library catalog could not be read: {e}"))
}

/// Resolves a catalog-relative path, refusing anything outside the library folder.
pub(crate) fn contained(root: &Path, relative: &str) -> Option<PathBuf> {
    let relative = Path::new(relative);
    let safe = relative
        .components()
        .all(|part| matches!(part, std::path::Component::Normal(_)));
    let path = root.join(relative);
    (safe && path.is_file()).then_some(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_paths_outside_the_library() {
        let root = std::env::temp_dir().join(format!("shrapwill-library-{}", std::process::id()));
        fs::create_dir_all(root.join("a")).unwrap();
        fs::write(root.join("a").join("s.webm"), b"x").unwrap();
        assert!(contained(&root, "a/s.webm").is_some());
        assert!(contained(&root, "../a/s.webm").is_none());
        assert!(contained(&root, "C:/Windows/win.ini").is_none());
        assert!(contained(&root, "a/missing.webm").is_none());
        fs::remove_dir_all(root).unwrap();
    }
}
