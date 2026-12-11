use cutline_core::{media, model};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
    process::Stdio,
    sync::atomic::Ordering,
    thread,
    time::Duration,
};

const FILES: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/speech_bundle.rs"));

pub(super) fn install(cache: &Path, cancel: &media::Cancel) -> Result<PathBuf, String> {
    if FILES.is_empty() {
        return Err("The offline speech models are missing from this build.".into());
    }
    let hashes: Vec<_> = FILES
        .iter()
        .map(|(_, bytes)| digest(&mut &bytes[..]))
        .collect::<Result<_, _>>()
        .map_err(|e| e.to_string())?;
    let mut fingerprint = Sha256::new();
    for hash in &hashes {
        fingerprint.update(hash);
    }
    let directory = cache
        .join("speech")
        .join(format!("{:x}", fingerprint.finalize()));
    for ((name, bytes), hash) in FILES.iter().zip(hashes) {
        check_cancel(cancel)?;
        let path = directory.join(name);
        let current = fs::File::open(&path)
            .and_then(|mut file| digest(&mut file))
            .ok();
        if current != Some(hash) {
            model::atomic_write(&path, bytes)?;
        }
    }
    Ok(directory)
}

fn digest(reader: &mut impl Read) -> io::Result<[u8; 32]> {
    let mut hash = Sha256::new();
    io::copy(reader, &mut hash)?;
    Ok(hash.finalize().into())
}

pub(super) fn check_cancel(cancel: &media::Cancel) -> Result<(), String> {
    if cancel.load(Ordering::Acquire) {
        Err("Cancelled".into())
    } else {
        Ok(())
    }
}

pub(super) fn run(
    directory: &Path,
    tool: &str,
    args: &[&str],
    cancel: &media::Cancel,
) -> Result<(), String> {
    check_cancel(cancel)?;
    let mut child = media::command(&directory.join(tool))
        .current_dir(directory)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Could not start the offline speech engine: {e}"))?;
    loop {
        if let Err(error) = check_cancel(cancel) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(error);
        }
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(_)) => return Err("Offline speech analysis failed.".into()),
            Ok(None) => thread::sleep(Duration::from_millis(30)),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(error.to_string());
            }
        }
    }
}

pub(super) fn read_output(path: &Path) -> Result<String, String> {
    let mut output = String::new();
    fs::File::open(path)
        .and_then(|file| file.take(4 * 1024 * 1024 + 1).read_to_string(&mut output))
        .map_err(|_| "The offline speech engine did not produce a readable result.")?;
    if output.len() > 4 * 1024 * 1024 {
        return Err("The offline speech engine returned too much data.".into());
    }
    Ok(output)
}
