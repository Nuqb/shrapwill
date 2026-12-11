//! Bounded record of blobs whose content already matched their hash. The record can be
//! saved to a small file so a later session skips re-hashing unchanged blobs.
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, VecDeque},
    fs::{self, Metadata},
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const LIMIT: usize = 65_536;
const RECORD_VERSION: u32 = 1;
/// Larger files are ignored; a full record is a few megabytes.
const RECORD_BYTE_LIMIT: u64 = 32 * 1024 * 1024;

#[derive(Clone, Copy, PartialEq, Eq)]
struct Stamp {
    length: u64,
    modified: Option<SystemTime>,
}
impl Stamp {
    fn of(meta: &Metadata) -> Self {
        Self {
            length: meta.len(),
            modified: meta.modified().ok(),
        }
    }
    /// Nanoseconds since the Unix epoch; stamps without a usable time are not saved.
    fn modified_nanos(&self) -> Option<u64> {
        let since = self.modified?.duration_since(UNIX_EPOCH).ok()?;
        u64::try_from(since.as_nanos()).ok()
    }
}

/// On-disk form: `[name, length, modified nanos]`, oldest first.
#[derive(Serialize, Deserialize)]
struct Record {
    version: u32,
    root: String,
    entries: Vec<(String, u64, u64)>,
}

/// A changed size or modification time forces verification again.
#[derive(Default)]
pub(super) struct VerifiedHashes {
    stamps: HashMap<String, Stamp>,
    order: VecDeque<String>,
    unsaved: bool,
}
impl VerifiedHashes {
    pub(super) fn contains(&self, key: &str, meta: &Metadata) -> bool {
        self.stamps.get(key) == Some(&Stamp::of(meta))
    }
    pub(super) fn insert(&mut self, key: String, meta: &Metadata) {
        self.insert_stamp(key, Stamp::of(meta));
        self.unsaved = true;
    }
    fn insert_stamp(&mut self, key: String, stamp: Stamp) {
        if self.stamps.insert(key.clone(), stamp).is_none() {
            self.order.push_back(key);
        }
        while self.order.len() > LIMIT {
            if let Some(oldest) = self.order.pop_front() {
                self.stamps.remove(&oldest);
            }
        }
    }

    /// Reads a saved record. A missing, unreadable or oversized file, another version,
    /// or a record written for a different pack root yields an empty set.
    pub(super) fn load(file: &Path, root: &str) -> Self {
        let mut verified = Self::default();
        let Some(record) = read_record(file).filter(|r| r.root == root) else {
            return verified;
        };
        for (name, length, nanos) in record.entries {
            if super::blob_name_is_valid(&name) {
                let modified = UNIX_EPOCH.checked_add(Duration::from_nanos(nanos));
                verified.insert_stamp(name, Stamp { length, modified });
            }
        }
        verified
    }

    /// Serializes the record when something was verified since the last call; the
    /// caller writes the bytes after releasing the lock.
    pub(super) fn take_unsaved(&mut self, root: &str) -> Option<Vec<u8>> {
        if !std::mem::take(&mut self.unsaved) {
            return None;
        }
        let entries = self
            .order
            .iter()
            .filter_map(|name| {
                let stamp = self.stamps.get(name)?;
                Some((name.clone(), stamp.length, stamp.modified_nanos()?))
            })
            .collect();
        let record = Record {
            version: RECORD_VERSION,
            root: root.to_owned(),
            entries,
        };
        serde_json::to_vec(&record).ok()
    }

    #[cfg(test)]
    pub(super) fn len(&self) -> usize {
        self.stamps.len()
    }
    #[cfg(test)]
    pub(super) const LIMIT: usize = LIMIT;
}

fn read_record(file: &Path) -> Option<Record> {
    let meta = fs::metadata(file).ok()?;
    if !meta.is_file() || meta.len() > RECORD_BYTE_LIMIT {
        return None;
    }
    let record: Record = serde_json::from_slice(&fs::read(file).ok()?).ok()?;
    (record.version == RECORD_VERSION).then_some(record)
}
