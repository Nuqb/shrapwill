//! Local media processes, probing, preview generation, and bounded cache.
use crate::{id, MediaAsset};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::hash_map::DefaultHasher,
    fs,
    hash::{Hash, Hasher},
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
    time::Duration,
};

pub type Cancel = Arc<AtomicBool>;
mod analysis;
pub mod audio;
mod cache;
mod direct;
pub mod leveling;
pub mod loudness;
mod preparation_lock;
mod preview;
mod probe;
mod process;
mod remux;
pub mod retime;
mod settings;
mod storage;
pub mod webm;
pub use cache::{evict_cache, managed_cache_size};
pub(crate) use preview::with_cache_dir;
pub use preview::{cache_key, prepare, prepare_artwork, prepare_with, Preparation};
pub use probe::{alpha_decoder, probe};
pub use process::*;
pub use settings::{codec_name, ExportKind, ExportSettings};
pub use storage::solid_state;
#[cfg(test)]
mod direct_tests;
#[cfg(test)]
mod tests;
