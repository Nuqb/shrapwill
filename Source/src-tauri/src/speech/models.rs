//! Whisper models: the built-in model and optional larger downloads.

use super::{http, transcribe::local::Model};
use serde::Serialize;
use shrapwill_updater::{manifest::Artifact, network};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::{atomic::Ordering, Mutex},
    time::Duration,
};

pub(super) const BUILT_IN: &str = "builtIn";
const FOLDER: &str = "speech-models";
const SOURCE: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";

struct Entry {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    file: &'static str,
    size: u64,
    sha256: &'static str,
    timing_preset: &'static str,
}

const BUILT_IN_ENTRY: Entry = Entry {
    id: BUILT_IN,
    name: "Base (built in)",
    description: "Fast and small. Best for clear speech in common languages.",
    file: "whisper.bin",
    size: 0,
    sha256: "",
    timing_preset: "base",
};

const DOWNLOADS: [Entry; 4] = [
    Entry {
        id: "small",
        name: "Small",
        description: "Clearly more accurate than Base and still quick.",
        file: "ggml-small-q5_1.bin",
        size: 190_085_487,
        sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
        timing_preset: "small",
    },
    Entry {
        id: "medium",
        name: "Medium",
        description: "More accurate than Small, especially for other languages. Slower.",
        file: "ggml-medium-q5_0.bin",
        size: 539_212_467,
        sha256: "19fea4b380c3a618ec4723c3eef2eb785ffba0d0538cf43f8f235e7b3b34220f",
        timing_preset: "medium",
    },
    Entry {
        id: "large-v3-turbo",
        name: "Large v3 Turbo",
        description: "Close to the most accurate, strong across languages, and fairly fast.",
        file: "ggml-large-v3-turbo-q5_0.bin",
        size: 574_041_195,
        sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
        timing_preset: "large.v3.turbo",
    },
    Entry {
        id: "large-v3",
        name: "Large v3",
        description: "The most accurate local model. The slowest.",
        file: "ggml-large-v3-q5_0.bin",
        size: 1_081_140_203,
        sha256: "d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1",
        timing_preset: "large.v3",
    },
];

/// Models being downloaded right now.
static DOWNLOADING: Mutex<Option<HashSet<&'static str>>> = Mutex::new(None);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ModelInfo {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    size: u64,
    built_in: bool,
    installed: bool,
    downloading: bool,
}

fn entry(id: &str) -> Option<&'static Entry> {
    std::iter::once(&BUILT_IN_ENTRY)
        .chain(DOWNLOADS.iter())
        .find(|entry| entry.id == id)
}

pub(super) fn known(id: &str) -> bool {
    entry(id).is_some()
}

pub(super) fn name(id: &str) -> &'static str {
    entry(id).map_or("Unknown model", |entry| entry.name)
}

fn path(data: &Path, entry: &Entry) -> PathBuf {
    data.join(FOLDER).join(entry.file)
}

fn installed(data: &Path, entry: &Entry) -> bool {
    fs::metadata(path(data, entry)).is_ok_and(|meta| meta.len() == entry.size)
}

fn downloading(id: &str) -> bool {
    DOWNLOADING
        .lock()
        .unwrap()
        .as_ref()
        .is_some_and(|set| set.contains(id))
}

pub(super) fn list(data: &Path) -> Vec<ModelInfo> {
    std::iter::once(&BUILT_IN_ENTRY)
        .chain(DOWNLOADS.iter())
        .map(|entry| ModelInfo {
            id: entry.id,
            name: entry.name,
            description: entry.description,
            size: entry.size,
            built_in: entry.id == BUILT_IN,
            installed: entry.id == BUILT_IN || installed(data, entry),
            downloading: downloading(entry.id),
        })
        .collect()
}

/// Finds a model for whisper.cpp to run from the speech program folder `engine`.
pub(super) fn model(data: &Path, engine: &Path, id: &str) -> Result<Model, String> {
    let entry = entry(id).ok_or("The chosen speech model is unknown. Choose another model.")?;
    if entry.id == BUILT_IN {
        return Ok(Model {
            path: PathBuf::from(entry.file),
            timing_preset: entry.timing_preset,
        });
    }
    if !installed(data, entry) {
        return Err(format!(
            "The {} speech model isn't downloaded. Download it in Settings > Captions & speech, or choose another model.",
            entry.name
        ));
    }
    Ok(Model {
        path: runnable_path(&path(data, entry), engine)?,
        timing_preset: entry.timing_preset,
    })
}

/// whisper.cpp can't open paths with characters outside ASCII on Windows. Such models are
/// linked into the speech program folder instead, which takes no extra disk space.
fn runnable_path(model: &Path, engine: &Path) -> Result<PathBuf, String> {
    if model.to_str().is_some_and(|path| path.is_ascii()) {
        return Ok(model.into());
    }
    let name = model.file_name().ok_or("Invalid speech model path.")?;
    let linked = Path::new("models").join(name);
    let target = engine.join(&linked);
    let size = |path: &Path| fs::metadata(path).map(|meta| meta.len()).ok();
    if size(&target) != size(model) {
        let _ = fs::remove_file(&target);
        fs::create_dir_all(engine.join("models")).map_err(|e| e.to_string())?;
        fs::hard_link(model, &target)
            .map_err(|_| "The speech model could not be prepared. Move Shrapwill's data folder to a path without special characters.")?;
    }
    Ok(linked)
}

/// Downloads a model, verifying its size and checksum before it can be used.
pub(super) fn download(
    data: &Path,
    id: &str,
    cancel: &cutline_core::media::Cancel,
    progress: &dyn Fn(f64),
) -> Result<(), String> {
    let entry = DOWNLOADS
        .iter()
        .find(|entry| entry.id == id)
        .ok_or("This speech model can't be downloaded.")?;
    if installed(data, entry) {
        return Ok(());
    }
    {
        let mut active = DOWNLOADING.lock().unwrap();
        if !active.get_or_insert_with(HashSet::new).insert(entry.id) {
            return Err(format!("The {} model is already downloading.", entry.name));
        }
    }
    let result = fetch(data, entry, cancel, progress);
    if let Some(active) = DOWNLOADING.lock().unwrap().as_mut() {
        active.remove(entry.id);
    }
    if cancel.load(Ordering::Acquire) {
        return Err("Cancelled".into());
    }
    result
}

fn fetch(
    data: &Path,
    entry: &Entry,
    cancel: &cutline_core::media::Cancel,
    progress: &dyn Fn(f64),
) -> Result<(), String> {
    let folder = data.join(FOLDER);
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let destination = path(data, entry);
    let partial = destination.with_extension("part");
    // Only one download per model runs at a time, so a leftover partial file is stale.
    let _ = fs::remove_file(&partial);
    let mut response = open(entry)?;
    let artifact = Artifact {
        url: String::new(),
        sha256: entry.sha256.into(),
        size: entry.size,
    };
    let transfer = network::Transfer {
        cancel,
        progress: by_percent(progress),
    };
    network::copy_verified(
        response.body_mut().as_reader(),
        &artifact,
        &partial,
        transfer,
    )
    .map_err(|_| {
        if cancel.load(Ordering::Acquire) {
            "Cancelled".to_owned()
        } else {
            "The model download was interrupted or failed verification. Try again.".to_owned()
        }
    })?;
    fs::rename(&partial, &destination).map_err(|e| e.to_string())
}

/// Reports download progress only when the whole percentage changes.
fn by_percent(progress: &dyn Fn(f64)) -> impl Fn(u64, u64) + '_ {
    let reported = std::cell::Cell::new(-1);
    move |done, total| {
        let percent = (done * 100 / total.max(1)) as i64;
        if percent != reported.replace(percent) {
            progress(done as f64 / total.max(1) as f64);
        }
    }
}

/// Starts the download from Hugging Face, which serves files from its own CDN.
fn open(entry: &Entry) -> Result<http::Response, String> {
    let allowed = |host: &str| host == "huggingface.co" || host.ends_with(".hf.co");
    let url = format!("{SOURCE}{}", entry.file);
    let response = http::get_from(&url, Duration::from_secs(6 * 3600), allowed)?;
    if !response.status().is_success() {
        return Err("The model download is unavailable right now. Try again later.".into());
    }
    Ok(response)
}

/// Deletes a downloaded model.
pub(super) fn delete(data: &Path, id: &str) -> Result<(), String> {
    let entry = DOWNLOADS
        .iter()
        .find(|entry| entry.id == id)
        .ok_or("The built-in model can't be deleted.")?;
    if downloading(entry.id) {
        return Err("Cancel the download before deleting the model.".into());
    }
    match fs::remove_file(path(data, entry)) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_download_has_a_checksum_size_and_timing_preset() {
        for entry in &DOWNLOADS {
            assert_eq!(entry.sha256.len(), 64, "{}", entry.id);
            assert!(entry.size > 100_000_000, "{}", entry.id);
            assert!(!entry.timing_preset.is_empty());
        }
        assert!(known(BUILT_IN) && known("large-v3-turbo") && !known("tiny"));
    }

    #[test]
    fn a_missing_download_explains_how_to_get_it() {
        let data = std::env::temp_dir().join(format!("shrapwill-models-{}", std::process::id()));
        let error = model(&data, &data, "small").unwrap_err();
        assert!(error.contains("Settings > Captions & speech"));
        assert_eq!(
            model(&data, &data, BUILT_IN).unwrap().path,
            PathBuf::from("whisper.bin")
        );
    }
}
