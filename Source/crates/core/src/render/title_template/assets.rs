//! Blob lookup for layered titles through the installed content pack.
//!
//! The pack root is resolved once by [`crate::content_pack`]; this module only adapts its
//! verified blob lookup. A missing pack or blob makes the affected layer unavailable; it
//! never panics.
use crate::content_pack::{self, ContentPack};
use std::path::PathBuf;
use std::sync::Arc;

/// Resolves template media and fonts. Implemented by the content pack.
pub trait TemplateAssets {
    /// Local path of a blob, or `None` when it is not installed.
    fn blob(&self, sha256: &str, ext: &str) -> Option<PathBuf>;
    /// FFmpeg used to decode media layers; `None` renders media layers as unavailable.
    fn ffmpeg(&self) -> Option<PathBuf> {
        None
    }
}

impl TemplateAssets for ContentPack {
    fn blob(&self, sha256: &str, ext: &str) -> Option<PathBuf> {
        self.blob_path(sha256, ext)
    }
}

/// A content pack (when one is installed) plus the FFmpeg used for media layers.
pub struct PackAssets {
    pack: Option<Arc<ContentPack>>,
    ffmpeg: Option<PathBuf>,
}

impl PackAssets {
    pub fn new(pack: Option<Arc<ContentPack>>, ffmpeg: Option<PathBuf>) -> Self {
        Self { pack, ffmpeg }
    }
    /// The process-wide installed pack (see [`content_pack::install`]).
    pub fn active(ffmpeg: Option<PathBuf>) -> Self {
        Self::new(content_pack::active(), ffmpeg)
    }
}

impl TemplateAssets for PackAssets {
    fn blob(&self, sha256: &str, ext: &str) -> Option<PathBuf> {
        self.pack.as_deref()?.blob_path(sha256, ext)
    }
    fn ffmpeg(&self) -> Option<PathBuf> {
        self.ffmpeg.clone()
    }
}
