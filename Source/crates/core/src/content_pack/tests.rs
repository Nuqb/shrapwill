use super::*;
use sha2::{Digest, Sha256};

struct TempPack(PathBuf);
impl TempPack {
    fn new(label: &str) -> Self {
        let root = std::env::temp_dir().join(format!(
            "shrapwill-content-pack-{label}-{}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(root.join("manifests")).unwrap();
        Self(root)
    }
    fn blob(&self, bytes: &[u8], ext: &str) -> String {
        let sha256 = hex(bytes);
        self.write_blob(&sha256, ext, bytes);
        sha256
    }
    fn write_blob(&self, sha256: &str, ext: &str, bytes: &[u8]) {
        let file = self.blob_file(sha256, ext);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, bytes).unwrap();
    }
    fn blob_file(&self, sha256: &str, ext: &str) -> PathBuf {
        self.0
            .join("content")
            .join(&sha256[..2])
            .join(format!("{sha256}.{ext}"))
    }
    /// Replaces a blob's bytes and then sets its modification time explicitly.
    fn rewrite_blob(&self, sha256: &str, ext: &str, bytes: &[u8], modified: std::time::SystemTime) {
        let file = self.blob_file(sha256, ext);
        fs::write(&file, bytes).unwrap();
        let handle = fs::File::options().write(true).open(&file).unwrap();
        handle.set_modified(modified).unwrap();
    }
    fn modified(&self, sha256: &str, ext: &str) -> std::time::SystemTime {
        fs::metadata(self.blob_file(sha256, ext))
            .unwrap()
            .modified()
            .unwrap()
    }
    fn root_key(&self) -> String {
        self.0.to_string_lossy().into_owned()
    }
    fn manifest(&self, name: &str, text: &str) {
        fs::write(self.0.join("manifests").join(format!("{name}.json")), text).unwrap();
    }
    fn open(&self) -> ContentPack {
        ContentPack::open(&self.0).unwrap()
    }
}
impl Drop for TempPack {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[test]
fn missing_pack_is_unavailable_without_error() {
    let root = std::env::temp_dir().join(format!("shrapwill-missing-{}", uuid::Uuid::new_v4()));
    let pack = ContentPack::open(&root).unwrap();
    assert!(!pack.available());
    assert_eq!(pack.blob_path(&"a".repeat(64), "png"), None);
    assert_eq!(pack.manifest("titles"), None);
    assert!(pack.fonts().is_empty());
}

#[test]
fn file_root_is_rejected() {
    let pack = TempPack::new("file-root");
    let file = pack.0.join("not-a-folder");
    fs::write(&file, b"x").unwrap();
    assert!(ContentPack::open(&file).is_err());
}

#[test]
fn verified_blob_resolves_with_normalized_names() {
    let pack = TempPack::new("verified");
    let sha256 = pack.blob(b"texture bytes", "png");
    let opened = pack.open();
    let path = opened.blob_path(&sha256.to_uppercase(), ".PNG").unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"texture bytes");
    assert_eq!(
        opened.blob_by_name(&format!("{sha256}.png")),
        Some(path.clone())
    );
    // Cached verification still resolves the same file.
    assert_eq!(opened.blob_path(&sha256, "png"), Some(path));
}

#[test]
fn hash_mismatch_is_rejected() {
    let pack = TempPack::new("mismatch");
    let claimed = hex(b"expected content");
    pack.write_blob(&claimed, "png", b"tampered content");
    assert_eq!(pack.open().blob_path(&claimed, "png"), None);
}

#[test]
fn content_changed_after_verification_is_rechecked() {
    let pack = TempPack::new("changed");
    let sha256 = pack.blob(b"original", "bin");
    let opened = pack.open();
    assert!(opened.blob_path(&sha256, "bin").is_some());
    pack.write_blob(&sha256, "bin", b"replaced with longer content");
    assert_eq!(opened.blob_path(&sha256, "bin"), None);
}

#[test]
fn path_escape_is_rejected() {
    let pack = TempPack::new("escape");
    let opened = pack.open();
    let valid = hex(b"x");
    for (sha256, ext) in [
        ("../../../../windows/system32/cmd", "exe"),
        (&valid[..63], "png"),
        (&format!("{}g", &valid[..63]), "png"),
        (&valid, "../png"),
        (&valid, "p/ng"),
        (&valid, ""),
        (&valid, "toolongext"),
    ] {
        assert_eq!(opened.blob_path(sha256, ext), None, "{sha256}.{ext}");
    }
    assert_eq!(opened.blob_by_name("../manifests/titles.json"), None);
    assert_eq!(opened.manifest("../../secrets"), None);
}

#[test]
fn verification_cache_is_bounded() {
    let pack = TempPack::new("bounded");
    let file = pack.0.join("stamp");
    fs::write(&file, b"x").unwrap();
    let meta = fs::metadata(&file).unwrap();
    let mut cache = VerifiedHashes::default();
    for index in 0..VerifiedHashes::LIMIT + 10 {
        cache.insert(format!("{index}"), &meta);
    }
    assert_eq!(cache.len(), VerifiedHashes::LIMIT);
    assert!(!cache.contains("0", &meta));
    assert!(cache.contains(&format!("{}", VerifiedHashes::LIMIT + 9), &meta));
}

#[test]
fn manifests_require_known_kind_and_version() {
    let pack = TempPack::new("manifests");
    pack.manifest("titles", r#"{"version":1,"entries":[{"id":"a"}]}"#);
    pack.manifest("effects", r#"{"version":2,"entries":[]}"#);
    pack.manifest("overlays", "not json");
    pack.manifest("unknown", r#"{"version":1,"entries":[]}"#);
    let opened = pack.open();
    let titles = opened.manifest("titles").unwrap();
    assert_eq!(titles["entries"][0]["id"], "a");
    assert_eq!(opened.manifest("effects"), None);
    assert_eq!(opened.manifest("overlays"), None);
    assert_eq!(opened.manifest("unknown"), None);
    assert_eq!(opened.manifest("motions"), None);
    // The raw form passed to the interface applies the same checks.
    let raw = opened.manifest_bytes("titles").unwrap();
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&raw).unwrap(),
        opened.manifest("titles").unwrap()
    );
    for kind in ["effects", "overlays", "unknown", "motions"] {
        assert_eq!(opened.manifest_bytes(kind), None, "{kind}");
    }
}

#[test]
fn fonts_skip_malformed_entries() {
    let pack = TempPack::new("fonts");
    let sha256 = hex(b"font");
    pack.manifest(
        "fonts",
        &serde_json::json!([
            {"family":"Sample","style":"Bold","weight":700,"sha256":sha256,"ext":"ttf"},
            {"family":"Broken","style":"Regular","weight":400,"sha256":"bad","ext":"ttf"},
            {"family":"Missing fields"}
        ])
        .to_string(),
    );
    let fonts = pack.open().fonts();
    assert_eq!(fonts.len(), 1);
    assert_eq!(fonts[0].family, "Sample");
    assert_eq!(fonts[0].weight, 700);
}

#[test]
fn root_precedence_prefers_setting_over_default() {
    if std::env::var_os(ROOT_VARIABLE).is_some() {
        return; // The environment override intentionally wins; nothing else to check.
    }
    let (root, source) = resolve_root(Some(Path::new("D:/Chosen Pack")));
    assert_eq!(
        (root, source),
        (PathBuf::from("D:/Chosen Pack"), RootSource::Setting)
    );
    let (root, source) = resolve_root(None);
    assert_eq!(
        (root, source),
        (PathBuf::from(DEFAULT_ROOT), RootSource::Default)
    );
}

/// Opens the pack with a record file and verifies one blob into it.
fn saved_record(pack: &TempPack, bytes: &[u8]) -> (String, PathBuf) {
    let sha256 = pack.blob(bytes, "png");
    let record = pack.0.join("pack-verified.json");
    let opened = pack.open().with_verified_record(&record);
    assert!(opened.blob_path(&sha256, "png").is_some());
    opened.save_verified_record();
    (sha256, record)
}

#[test]
fn verified_record_round_trips() {
    let pack = TempPack::new("record");
    let (sha256, record) = saved_record(&pack, b"persisted texture");
    let meta = fs::metadata(pack.blob_file(&sha256, "png")).unwrap();
    let loaded = VerifiedHashes::load(&record, &pack.root_key());
    assert_eq!(loaded.len(), 1);
    assert!(loaded.contains(&format!("{sha256}.png"), &meta));
    // A later session trusts the unchanged stamp: same-size content with the original
    // time resolves without being hashed again.
    let modified = pack.modified(&sha256, "png");
    pack.rewrite_blob(&sha256, "png", b"PERSISTED TEXTURE", modified);
    let reopened = pack.open().with_verified_record(&record);
    assert!(reopened.blob_path(&sha256, "png").is_some());
}

#[test]
fn verified_record_for_another_root_is_discarded() {
    let pack = TempPack::new("record-root");
    let (sha256, record) = saved_record(&pack, b"root bound");
    assert_eq!(VerifiedHashes::load(&record, "D:/Another Pack").len(), 0);
    // Through the pack: a record written for another root does not skip hashing.
    let other = TempPack::new("record-other");
    let other_sha = other.blob(b"root bound", "png");
    assert_eq!(other_sha, sha256);
    let modified = other.modified(&sha256, "png");
    other.rewrite_blob(&sha256, "png", b"ROOT BOUND", modified);
    let opened = other.open().with_verified_record(&record);
    assert_eq!(opened.blob_path(&sha256, "png"), None);
}

#[test]
fn stale_saved_stamp_is_hashed_again() {
    let pack = TempPack::new("record-stale");
    let (sha256, record) = saved_record(&pack, b"stamp check");
    let later = pack.modified(&sha256, "png") + std::time::Duration::from_secs(5);
    // Same size, newer time: the content is hashed again and rejected.
    pack.rewrite_blob(&sha256, "png", b"STAMP CHECK", later);
    let reopened = pack.open().with_verified_record(&record);
    assert_eq!(reopened.blob_path(&sha256, "png"), None);
    // The original bytes at the new time hash correctly and verify again.
    pack.rewrite_blob(&sha256, "png", b"stamp check", later);
    assert!(reopened.blob_path(&sha256, "png").is_some());
}

#[test]
fn malformed_or_unknown_records_are_ignored() {
    let pack = TempPack::new("record-malformed");
    let record = pack.0.join("pack-verified.json");
    let root = pack.root_key();
    for text in [
        "not json".to_string(),
        serde_json::json!({"version": 99, "root": root, "entries": []}).to_string(),
        serde_json::json!({"version": 1, "root": root, "entries": [["../escape.png", 1, 1]]})
            .to_string(),
    ] {
        fs::write(&record, text).unwrap();
        assert_eq!(VerifiedHashes::load(&record, &root).len(), 0);
    }
    assert_eq!(
        VerifiedHashes::load(&pack.0.join("missing.json"), &root).len(),
        0
    );
}
