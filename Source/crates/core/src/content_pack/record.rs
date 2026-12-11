//! Keeps the verified-blob record in a file (normally `pack-verified.json` in the app
//! cache) so later sessions skip hashing blobs whose size and modification time are
//! unchanged. Loading happens once, before the first lookup; saving is debounced onto
//! a background thread so lookups never wait for the write.
use super::verified::VerifiedHashes;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, Once,
    },
    time::Duration,
};

/// Verifications within this window are written together.
const SAVE_DELAY: Duration = Duration::from_secs(2);

pub(super) struct VerifiedRecord {
    file: PathBuf,
    root: String,
    loaded: Once,
    scheduled: Arc<AtomicBool>,
    /// Serializes snapshot and write so an older snapshot never replaces a newer one.
    writing: Arc<Mutex<()>>,
}
impl VerifiedRecord {
    pub(super) fn new(file: PathBuf, root: String) -> Self {
        Self {
            file,
            root,
            loaded: Once::new(),
            scheduled: Arc::new(AtomicBool::new(false)),
            writing: Arc::new(Mutex::new(())),
        }
    }

    /// Replaces the (still empty) in-memory set with the saved record. Concurrent
    /// first lookups wait here, so none of them hashes a blob the record vouches for.
    pub(super) fn load_once(&self, verified: &Mutex<VerifiedHashes>) {
        self.loaded.call_once(|| {
            let saved = VerifiedHashes::load(&self.file, &self.root);
            if let Ok(mut current) = verified.lock() {
                *current = saved;
            }
        });
    }

    /// Writes the record shortly after the first new verification of a burst.
    pub(super) fn schedule_save(&self, verified: &Arc<Mutex<VerifiedHashes>>) {
        if self.scheduled.swap(true, Ordering::AcqRel) {
            return;
        }
        let target = self.target();
        let (verified, scheduled) = (Arc::downgrade(verified), self.scheduled.clone());
        let spawned = std::thread::Builder::new()
            .name("pack-verified-save".into())
            .spawn(move || {
                std::thread::sleep(SAVE_DELAY);
                // Cleared first so verifications during the write schedule another save.
                scheduled.store(false, Ordering::Release);
                // A pack that was replaced in the meantime has nothing left to save.
                if let Some(verified) = verified.upgrade() {
                    target.save(&verified);
                }
            });
        if spawned.is_err() {
            self.scheduled.store(false, Ordering::Release);
        }
    }

    /// Writes any unsaved verifications immediately.
    pub(super) fn save_now(&self, verified: &Mutex<VerifiedHashes>) {
        self.target().save(verified);
    }

    fn target(&self) -> SaveTarget {
        SaveTarget {
            file: self.file.clone(),
            root: self.root.clone(),
            writing: self.writing.clone(),
        }
    }
}

struct SaveTarget {
    file: PathBuf,
    root: String,
    writing: Arc<Mutex<()>>,
}
impl SaveTarget {
    fn save(&self, verified: &Mutex<VerifiedHashes>) {
        let Ok(_writing) = self.writing.lock() else {
            return;
        };
        // Serialize under the set's lock, write after releasing it.
        let bytes = verified
            .lock()
            .ok()
            .and_then(|mut set| set.take_unsaved(&self.root));
        if let Some(bytes) = bytes {
            // A failed write only means the next session verifies those blobs again.
            let _ = crate::model::atomic_write(&self.file, &bytes);
        }
    }
}
