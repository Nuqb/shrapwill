fn main() {
    speech_bundle();
    mcp_server();
    println!("cargo:rerun-if-changed=../scripts/update-helper/UpdateHelper.cs");
    println!("cargo:rerun-if-changed=../config/updates.json");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let compiler = std::path::PathBuf::from(std::env::var_os("WINDIR").unwrap())
            .join("Microsoft.NET/Framework64/v4.0.30319/csc.exe");
        let output = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap())
            .join("shrapwill-update-helper.exe");
        let status = std::process::Command::new(compiler)
            .args([
                "/nologo",
                "/target:winexe",
                "/optimize+",
                "/reference:System.Windows.Forms.dll",
            ])
            .arg(format!("/out:{}", output.display()))
            .arg("UpdateHelper.cs")
            .current_dir(
                std::path::PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").unwrap())
                    .join("..")
                    .join("scripts")
                    .join("update-helper"),
            )
            .status()
            .expect("Windows update helper compiler");
        assert!(
            status.success(),
            "Could not build the update handoff helper"
        );
    }
    tauri_build::build()
}

fn speech_bundle() {
    use std::{env, fs, path::PathBuf, process::Command};
    let source = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("..");
    let input = source.join("target").join("speech-bundle");
    let worker = source
        .join("scripts")
        .join("speech")
        .join("SpeakerAnalysis.cs");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let files = [
        "whisper-cli.exe",
        "whisper.dll",
        "ggml.dll",
        "ggml-base.dll",
        "ggml-cpu.dll",
        "msvcp140.dll",
        "vcruntime140.dll",
        "vcruntime140_1.dll",
        "vcomp140.dll",
        "sherpa-onnx-c-api.dll",
        "onnxruntime.dll",
        "onnxruntime_providers_shared.dll",
        "whisper.bin",
        "segmentation.onnx",
        "speaker.onnx",
    ];
    println!("cargo:rerun-if-changed={}", input.display());
    println!("cargo:rerun-if-changed={}", worker.display());
    let supported = env::var("TARGET").as_deref() == Ok("x86_64-pc-windows-msvc");
    let mut entries = String::new();
    if supported && files.iter().all(|file| input.join(file).is_file()) {
        let helper = out.join("speaker-analysis.exe");
        let compiler = PathBuf::from(env::var_os("WINDIR").unwrap())
            .join("Microsoft.NET/Framework64/v4.0.30319/csc.exe");
        let status = Command::new(compiler)
            .args(["/nologo", "/target:exe", "/platform:x64", "/optimize+"])
            .arg(format!("/out:{}", helper.display()))
            .arg(&worker)
            .status()
            .expect("Could not start the speaker worker compiler");
        assert!(status.success(), "Could not compile the speaker worker");
        for (name, path) in files
            .iter()
            .map(|name| (*name, input.join(name)))
            .chain(std::iter::once(("speaker-analysis.exe", helper)))
        {
            entries.push_str(&format!("({name:?}, include_bytes!({path:?})),\n"));
        }
    } else if supported && env::var("PROFILE").as_deref() == Ok("release") {
        panic!("Run npm run prepare:speech before building the Windows release.");
    }
    fs::write(out.join("speech_bundle.rs"), format!("&[\n{entries}]"))
        .expect("Could not write speech bundle manifest");
}

/// Carries shrapwill-mcp.exe inside the app; see src/mcp/install.rs. scripts/tauri.mjs
/// builds it into target/mcp-server before building the app.
fn mcp_server() {
    use std::{env, path::PathBuf};
    let server = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap())
        .join("../target/mcp-server/shrapwill-mcp.exe");
    println!("cargo:rustc-check-cfg=cfg(embedded_mcp)");
    println!("cargo:rerun-if-changed={}", server.display());
    if server.is_file() {
        println!("cargo:rustc-cfg=embedded_mcp");
        println!("cargo:rustc-env=SHRAPWILL_MCP_EXE={}", server.display());
    } else if env::var("PROFILE").as_deref() == Ok("release") {
        panic!("Run npm run prepare:mcp before building the Windows release.");
    }
}
