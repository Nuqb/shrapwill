//! Keeps shrapwill-mcp.exe in the data folder, so the path written into AI apps' settings
//! survives updates and moves of Shrapwill itself.
//!
//! Release builds carry the server inside the app (see build.rs), so update packages need
//! no new file that older updaters would refuse. Development builds use the copy cargo
//! builds beside the app.
use cutline_core::model::atomic_write;
use std::{
    borrow::Cow,
    fs,
    path::{Path, PathBuf},
};

const NAME: &str = "shrapwill-mcp.exe";
const OLD: &str = "shrapwill-mcp-old-";

#[cfg(embedded_mcp)]
const EMBEDDED: Option<&[u8]> = Some(include_bytes!(env!("SHRAPWILL_MCP_EXE")));
#[cfg(not(embedded_mcp))]
const EMBEDDED: Option<&[u8]> = None;

fn source() -> Option<Cow<'static, [u8]>> {
    EMBEDDED.map(Cow::Borrowed).or_else(|| {
        let beside = std::env::current_exe().ok()?.with_file_name(NAME);
        fs::read(beside).ok().map(Cow::Owned)
    })
}

/// Where AI apps' settings point.
pub(crate) fn server_path(data: &Path) -> PathBuf {
    data.join("mcp").join(NAME)
}

/// Puts this version's server in place and returns its path.
pub(crate) fn install(data: &Path) -> Result<PathBuf, String> {
    let bytes = source().ok_or("This build of Shrapwill does not include shrapwill-mcp.exe.")?;
    put(&server_path(data), &bytes)?;
    Ok(server_path(data))
}

/// An AI app may be running the old copy. Windows lets a running program be renamed but not
/// replaced, so it is moved aside and deleted on a later start, once nothing uses it.
fn put(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = target.parent().ok_or("Invalid server location.")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    remove_old(dir);
    if fs::read(target).is_ok_and(|current| current == bytes) {
        return Ok(());
    }
    if target.exists() && fs::remove_file(target).is_err() {
        let aside = dir.join(format!("{OLD}{}.exe", uuid::Uuid::new_v4().simple()));
        fs::rename(target, &aside)
            .map_err(|e| format!("Could not update shrapwill-mcp.exe: {e}"))?;
    }
    atomic_write(target, bytes)
}

fn remove_old(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if entry.file_name().to_string_lossy().starts_with(OLD) {
            let _ = fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_version_replaces_the_copy_and_an_unchanged_one_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let target = server_path(dir.path());
        put(&target, b"one").unwrap();
        let written = fs::metadata(&target).unwrap().modified().unwrap();
        put(&target, b"one").unwrap();
        assert_eq!(fs::metadata(&target).unwrap().modified().unwrap(), written);
        put(&target, b"two").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"two");
    }

    #[test]
    fn a_copy_in_use_is_moved_aside_and_cleaned_up_later() {
        let dir = tempfile::tempdir().unwrap();
        let target = server_path(dir.path());
        put(&target, b"one").unwrap();
        let mcp = target.parent().unwrap();
        // Stands in for an old copy an AI app was still running last time.
        fs::write(mcp.join(format!("{OLD}abc.exe")), b"old").unwrap();
        put(&target, b"two").unwrap();
        let names: Vec<_> = fs::read_dir(mcp)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(names, [NAME]);
    }
}
