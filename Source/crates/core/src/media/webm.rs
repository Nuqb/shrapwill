//! WebM files with an alpha channel. FFmpeg's built-in VP8/VP9 decoders drop the
//! alpha plane; the libvpx decoders keep it, so those inputs name them explicitly.
use std::{fs, io::Read, path::Path};

/// Matroska headers (including the track entry) sit at the start of the file.
const HEADER_BYTES: u64 = 64 * 1024;
/// `AlphaMode` element (0x53C0) with a one-byte size holding the value 1.
const ALPHA_MODE_ON: [u8; 4] = [0x53, 0xC0, 0x81, 0x01];

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|w| w == needle)
}

/// The decoder that preserves alpha for a WebM with `AlphaMode` set, if any.
pub fn alpha_decoder(path: &Path) -> Option<&'static str> {
    let is_webm = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("webm"));
    if !is_webm {
        return None;
    }
    let mut header = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(HEADER_BYTES)
        .read_to_end(&mut header)
        .ok()?;
    if !contains(&header, &ALPHA_MODE_ON) {
        return None;
    }
    if contains(&header, b"V_VP9") {
        Some("libvpx-vp9")
    } else if contains(&header, b"V_VP8") {
        Some("libvpx")
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!("shrapwill-{}-{name}", std::process::id()));
        fs::write(&path, bytes).unwrap();
        path
    }

    #[test]
    fn picks_libvpx_only_for_webm_with_alpha_mode() {
        let mut vp8 = b"\x1aE\xdf\xa3....V_VP8....".to_vec();
        vp8.extend_from_slice(&ALPHA_MODE_ON);
        let mut vp9 = b"....V_VP9....".to_vec();
        vp9.extend_from_slice(&ALPHA_MODE_ON);
        let cases = [
            (write("a.webm", &vp8), Some("libvpx")),
            (write("b.webm", &vp9), Some("libvpx-vp9")),
            (write("c.webm", b"....V_VP9...."), None),
            (write("d.mp4", &vp9), None),
        ];
        for (path, expected) in cases {
            assert_eq!(alpha_decoder(&path), expected, "{}", path.display());
            let _ = fs::remove_file(path);
        }
    }
}
