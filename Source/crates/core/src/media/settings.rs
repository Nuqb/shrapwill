use super::*;

/// What an export writes, chosen by its file format.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExportKind {
    Video,
    Audio,
    Image,
}

const VIDEO_FORMATS: [&str; 4] = ["mp4", "mov", "mkv", "webm"];
const AUDIO_FORMATS: [&str; 4] = ["mp3", "wav", "m4a", "flac"];
const IMAGE_FORMATS: [&str; 2] = ["png", "jpg"];
const HARDWARE_FAMILIES: [&str; 3] = ["nvenc", "qsv", "amf"];

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSettings {
    pub width: u32,
    pub height: u32,
    /// draft, balanced or high.
    pub quality: String,
    /// "software", or a hardware encoder for `codec`, for example "hevc_nvenc".
    pub encoder: String,
    /// The output file format: mp4, mov, mkv or webm video; mp3, wav, m4a or flac
    /// audio; png or jpg for one frame.
    #[serde(default = "default_format")]
    pub format: String,
    /// The video codec: h264, hevc or vp9. Ignored for audio and images.
    #[serde(default = "default_codec")]
    pub codec: String,
}

fn default_format() -> String {
    "mp4".into()
}

fn default_codec() -> String {
    "h264".into()
}

impl Default for ExportSettings {
    fn default() -> Self {
        Self {
            width: 1920,
            height: 1080,
            quality: "balanced".into(),
            encoder: "software".into(),
            format: default_format(),
            codec: default_codec(),
        }
    }
}

impl ExportSettings {
    pub fn kind(&self) -> ExportKind {
        if AUDIO_FORMATS.contains(&self.format.as_str()) {
            ExportKind::Audio
        } else if IMAGE_FORMATS.contains(&self.format.as_str()) {
            ExportKind::Image
        } else {
            ExportKind::Video
        }
    }

    /// Whether the software encoder is used.
    pub fn software(&self) -> bool {
        self.encoder == "software"
    }

    /// Checks that the format, codec, encoder, quality and size work together.
    pub fn validate(&self) -> Result<(), String> {
        let known = VIDEO_FORMATS
            .iter()
            .chain(&AUDIO_FORMATS)
            .chain(&IMAGE_FORMATS)
            .any(|format| *format == self.format);
        if !known || !["draft", "balanced", "high"].contains(&self.quality.as_str()) {
            return Err("Unsupported export setting.".into());
        }
        if self.kind() == ExportKind::Audio {
            return Ok(());
        }
        if self.kind() == ExportKind::Video {
            self.validate_codec()?;
        }
        if self.width < 64
            || self.height < 64
            || self.width > 1920
            || self.height > 1920
            || !self.width.is_multiple_of(2)
            || !self.height.is_multiple_of(2)
        {
            return Err("Choose an even output size up to 1920 pixels per side.".into());
        }
        Ok(())
    }

    fn validate_codec(&self) -> Result<(), String> {
        let codecs: &[&str] = match self.format.as_str() {
            "webm" => &["vp9"],
            "mkv" => &["h264", "hevc", "vp9"],
            _ => &["h264", "hevc"],
        };
        if !codecs.contains(&self.codec.as_str()) {
            return Err(format!(
                "{} files cannot hold {} video.",
                self.format.to_uppercase(),
                codec_name(&self.codec)
            ));
        }
        let hardware = self.codec != "vp9"
            && self
                .encoder
                .strip_prefix(&format!("{}_", self.codec))
                .is_some_and(|family| HARDWARE_FAMILIES.contains(&family));
        if !self.software() && !hardware {
            return Err(format!(
                "GPU encoding is unavailable for {} video.",
                codec_name(&self.codec)
            ));
        }
        Ok(())
    }
}

/// The name people know a codec by.
pub fn codec_name(codec: &str) -> &str {
    match codec {
        "h264" => "H.264",
        "hevc" => "H.265",
        "vp9" => "VP9",
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings(format: &str, codec: &str, encoder: &str) -> ExportSettings {
        ExportSettings {
            format: format.into(),
            codec: codec.into(),
            encoder: encoder.into(),
            ..Default::default()
        }
    }

    #[test]
    fn formats_choose_the_kind_of_export() {
        assert_eq!(
            settings("mov", "h264", "software").kind(),
            ExportKind::Video
        );
        assert_eq!(
            settings("flac", "h264", "software").kind(),
            ExportKind::Audio
        );
        assert_eq!(
            settings("jpg", "h264", "software").kind(),
            ExportKind::Image
        );
    }

    #[test]
    fn containers_accept_only_codecs_they_can_hold() {
        assert!(settings("mp4", "hevc", "hevc_nvenc").validate().is_ok());
        assert!(settings("mkv", "vp9", "software").validate().is_ok());
        assert!(settings("webm", "h264", "software").validate().is_err());
        assert!(settings("mp4", "vp9", "software").validate().is_err());
    }

    #[test]
    fn gpu_encoders_must_match_the_codec() {
        assert!(settings("mp4", "h264", "hevc_nvenc").validate().is_err());
        assert!(settings("webm", "vp9", "vp9_qsv").validate().is_err());
        assert!(settings("mp4", "h264", "h264_amf").validate().is_ok());
    }

    #[test]
    fn audio_ignores_the_picture_size() {
        let mut audio = settings("wav", "h264", "software");
        audio.width = 0;
        assert!(audio.validate().is_ok());
        audio.format = "png".into();
        assert!(audio.validate().is_err());
    }

    #[test]
    fn older_requests_default_to_h264_mp4() {
        let settings: ExportSettings = serde_json::from_str(
            r#"{"width":1280,"height":720,"quality":"high","encoder":"h264_nvenc"}"#,
        )
        .unwrap();
        assert_eq!(
            (settings.format.as_str(), settings.codec.as_str()),
            ("mp4", "h264")
        );
        assert!(settings.validate().is_ok());
    }
}
