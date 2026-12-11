use crate::transition_sources::OriginalShader;
use std::{
    fs,
    path::{Path, PathBuf},
};

const HELPER: &str = "transition-gpu.exe";

/// Libraries the effect helper loads from its own folder.
const RUNTIME_LIBRARIES: [(&str, &[u8]); 2] = [
    (
        "libEGL.dll",
        include_bytes!("../../../../src-tauri/binaries/ported-angle/libEGL.dll"),
    ),
    (
        "libGLESv2.dll",
        include_bytes!("../../../../src-tauri/binaries/ported-angle/libGLESv2.dll"),
    ),
];

/// Runtime and models for effects that analyse the picture.
const VISION_FILES: [(&str, &[u8]); 4] = [
    (
        "onnxruntime.dll",
        include_bytes!("../../../../src-tauri/binaries/vision/onnxruntime.dll"),
    ),
    (
        "onnxruntime_providers_shared.dll",
        include_bytes!("../../../../src-tauri/binaries/vision/onnxruntime_providers_shared.dll"),
    ),
    (
        "human_segmentation_pphumanseg_2023mar.onnx",
        include_bytes!(
            "../../../../src-tauri/binaries/vision/human_segmentation_pphumanseg_2023mar.onnx"
        ),
    ),
    (
        "face_detection_yunet_2023mar.onnx",
        include_bytes!("../../../../src-tauri/binaries/vision/face_detection_yunet_2023mar.onnx"),
    ),
];

fn extract(directory: &Path, files: &[(&str, &[u8])]) -> Result<(), String> {
    for (name, bytes) in files {
        let file = directory.join(name);
        if !file.exists() {
            fs::write(file, bytes).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

pub(super) fn runtime(directory: &Path) -> Result<PathBuf, String> {
    let helper = directory.join(HELPER);
    #[cfg(windows)]
    if !helper.exists() {
        fs::write(
            &helper,
            include_bytes!(concat!(env!("OUT_DIR"), "/transition-gpu.exe")),
        )
        .map_err(|e| e.to_string())?;
    }
    extract(directory, &RUNTIME_LIBRARIES)?;
    Ok(helper)
}

/// Hard-links the helper, libraries and models already extracted in `from` into `to`, so
/// folders of one export share a single extraction. Anything missing is extracted on use.
pub(super) fn share_extracted(from: &Path, to: &Path) {
    let names = RUNTIME_LIBRARIES
        .iter()
        .chain(&VISION_FILES)
        .map(|(name, _)| *name)
        .chain([HELPER]);
    for name in names {
        let (source, target) = (from.join(name), to.join(name));
        if source.exists() && !target.exists() {
            let _ = fs::hard_link(source, target);
        }
    }
}
pub(super) fn shader(directory: &Path, entry: &OriginalShader) -> Result<PathBuf, String> {
    shader_with_strength(directory, entry, 1.)
}
pub(super) fn shader_with_strength(
    directory: &Path,
    entry: &OriginalShader,
    strength: f64,
) -> Result<PathBuf, String> {
    shader_for_layer(directory, entry, strength, false)
}
pub(super) fn shader_for_layer(
    directory: &Path,
    entry: &OriginalShader,
    strength: f64,
    transparent: bool,
) -> Result<PathBuf, String> {
    let file = directory.join(format!("{}.frag", entry.kind));
    fs::write(&file, format!("{}\n{}", entry.preamble, entry.body)).map_err(|e| e.to_string())?;
    if !entry.analysis.is_empty() {
        vision(directory)?;
    }
    let pack = crate::content_pack::active();
    let textures = native_textures(entry, pack.as_deref())?;
    let recipe = serde_json::json!({"sceneInputs":entry.scene_inputs,"textures":textures,"passes":entry.passes,"analysis":entry.analysis,"switchInput":entry.switch_input,"curves":entry.curves,"strength":strength,"transparentEdges":transparent});
    fs::write(file.with_extension("frag.json"), recipe.to_string()).map_err(|e| e.to_string())?;
    for group in &textures {
        for name in group["files"].as_array().into_iter().flatten() {
            let name = name.as_str().unwrap_or_default();
            // Content-pack textures are absolute paths to the external pack's blobs. The GPU
            // helper opens them in place; they are never copied from or embedded in the app.
            if Path::new(name).is_absolute() {
                if !Path::new(name).is_file() {
                    return Err("Missing content pack media".into());
                }
                continue;
            }
            let asset = directory.join(name);
            if !asset.exists() {
                write_texture(&asset, name)?;
            }
        }
    }
    Ok(file)
}
/// Texture groups as the GPU helper reads them: `files` are compiled-in names or absolute
/// paths of verified pack blobs; playback-only frames are left out.
fn native_textures(
    entry: &OriginalShader,
    pack: Option<&crate::content_pack::ContentPack>,
) -> Result<Vec<serde_json::Value>, String> {
    entry
        .textures
        .iter()
        .map(|group| {
            let files = group
                .files
                .iter()
                .map(|file| crate::transition_sources::native_texture_file(file, pack))
                .collect::<Result<Vec<_>, _>>()?;
            let mut value = serde_json::to_value(group).map_err(|e| e.to_string())?;
            value["files"] = serde_json::json!(files);
            Ok(value)
        })
        .collect()
}
/// Compiled-in textures take precedence; other content-addressed names are
/// copied from the verified external content pack when it provides them.
fn write_texture(asset: &Path, name: &str) -> Result<(), String> {
    if let Some(bytes) = crate::texture_assets::get(name) {
        return fs::write(asset, bytes).map_err(|e| e.to_string());
    }
    let source = crate::content_pack::active()
        .and_then(|pack| pack.blob_by_name(name))
        .ok_or("Missing original texture")?;
    let partial = asset.with_extension("partial");
    fs::copy(&source, &partial)
        .and_then(|_| fs::rename(&partial, asset))
        .map_err(|e| {
            let _ = fs::remove_file(&partial);
            e.to_string()
        })
}
pub(super) fn vision(directory: &Path) -> Result<(), String> {
    extract(directory, &VISION_FILES)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::content_pack::{install, ContentPack};
    use crate::transition_sources::TextureGroup;
    use std::fs;

    #[test]
    fn uncompiled_texture_names_fall_back_to_the_content_pack() {
        let root = std::env::temp_dir().join(format!("shrapwill-texture-{}", uuid::Uuid::new_v4()));
        let sha256 = "4862f447f2c7f272fa2f4aaf89dadb3b1ac09105bd5864f8d1a0c9452bb0a226";
        let folder = root.join("content").join(&sha256[..2]);
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join(format!("{sha256}.png")), b"pack").unwrap();
        install(ContentPack::open(&root).unwrap());
        let output = root.join("output");
        fs::create_dir_all(&output).unwrap();
        let asset = output.join(format!("{sha256}.png"));
        write_texture(&asset, &format!("{sha256}.png")).unwrap();
        assert_eq!(fs::read(&asset).unwrap(), b"pack");
        let missing = format!("{}.png", "0".repeat(64));
        assert!(write_texture(&output.join(&missing), &missing).is_err());
        let _ = fs::remove_dir_all(root);
    }

    fn effect(files: Vec<serde_json::Value>) -> OriginalShader {
        let texture =
            serde_json::json!({"files": files, "format": "video", "browserFrames": ["a.webp"]});
        OriginalShader {
            kind: "pack_overlay".into(),
            status: "shader".into(),
            body: "vec4 FUNCNAME(vec2 tc){return INPUT2(tc);}".into(),
            preamble: String::new(),
            utility: false,
            legacy: false,
            family: "effect".into(),
            scene_inputs: 1,
            textures: vec![serde_json::from_value::<TextureGroup>(texture).unwrap()],
            passes: vec![],
            analysis: String::new(),
            switch_input: false,
            curves: serde_json::Value::Null,
            requires: vec![],
        }
    }

    #[test]
    fn content_pack_textures_are_referenced_in_place() {
        let directory = std::env::temp_dir().join(format!("shrapwill-pack-{}", std::process::id()));
        fs::create_dir_all(&directory).unwrap();
        let blob = directory.join("blob.mp4");
        fs::write(&blob, b"media").unwrap();
        let entry = effect(vec![blob.to_string_lossy().into()]);
        let shader = shader_with_strength(&directory, &entry, 0.5).unwrap();
        let recipe = fs::read_to_string(shader.with_extension("frag.json")).unwrap();
        assert!(recipe.contains("blob.mp4"));
        assert!(!recipe.contains("browserFrames"));
        let missing = effect(vec![directory.join("absent.mp4").to_string_lossy().into()]);
        assert!(shader_with_strength(&directory, &missing, 1.).is_err());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn pack_blob_references_become_absolute_verified_paths() {
        use sha2::{Digest, Sha256};
        let root = std::env::temp_dir().join(format!("shrapwill-blobs-{}", uuid::Uuid::new_v4()));
        let bytes = b"overlay video";
        let sha256: String = Sha256::digest(bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        let folder = root.join("content").join(&sha256[..2]);
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join(format!("{sha256}.mp4")), bytes).unwrap();
        let pack = ContentPack::open(&root).unwrap();
        let entry = effect(vec![serde_json::json!({"sha256": sha256, "ext": "mp4"})]);
        let textures = native_textures(&entry, Some(&pack)).unwrap();
        let file = textures[0]["files"][0].as_str().unwrap();
        assert!(Path::new(file).is_absolute() && Path::new(file).is_file());
        assert!(textures[0].get("browserFrames").is_none());
        let missing = effect(vec![
            serde_json::json!({"sha256": "0".repeat(64), "ext": "mp4"}),
        ]);
        assert!(native_textures(&missing, Some(&pack)).is_err());
        assert!(native_textures(&entry, None).is_err());
        let _ = fs::remove_dir_all(root);
    }
}
