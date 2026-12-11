use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TitleFill {
    Solid,
    Gradient {
        angle: f64,
        stops: Vec<GradientStop>,
    },
    /// A normalized JPEG tile embedded in the project so moving the source is safe.
    Texture {
        image: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct GradientStop {
    pub position: f64,
    pub color: String,
}

impl TitleFill {
    pub(crate) fn validate(&self) -> Result<(), String> {
        let valid = match self {
            Self::Solid => true,
            Self::Gradient { angle, stops } => {
                (-360.0..=360.).contains(angle)
                    && (2..=12).contains(&stops.len())
                    && stops
                        .windows(2)
                        .all(|pair| pair[0].position <= pair[1].position)
                    && stops.iter().all(|s| {
                        (0.0..=1.).contains(&s.position)
                            && super::title_format::is_hex_color(&s.color)
                    })
            }
            Self::Texture { image } => valid_tile(image),
        };
        valid
            .then_some(())
            .ok_or_else(|| "Invalid title fill.".into())
    }
}

fn valid_tile(image: &str) -> bool {
    let Some(encoded) = image.strip_prefix("data:image/jpeg;base64,") else {
        return false;
    };
    if encoded.len() > 96 * 1024 {
        return false;
    }
    let Ok(bytes) = STANDARD.decode(encoded) else {
        return false;
    };
    bytes.starts_with(&[0xff, 0xd8, 0xff])
        && imagesize::blob_size(&bytes)
            .is_ok_and(|s| (1..=256).contains(&s.width) && (1..=256).contains(&s.height))
}
