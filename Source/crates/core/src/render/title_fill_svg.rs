use crate::TitleFill;
use std::fmt::Write;

/// The editor stores angles clockwise from left-to-right.
pub(super) fn definition(fill: &TitleFill) -> Option<String> {
    fill.validate().ok()?;
    match fill {
        TitleFill::Solid => None,
        TitleFill::Gradient { angle, stops } => {
            let radians = angle.to_radians();
            let (dy, dx) = radians.sin_cos();
            let extent = (dx.abs() + dy.abs()) * 0.5;
            let (x1, y1) = (0.5 - dx * extent, 0.5 - dy * extent);
            let (x2, y2) = (1. - x1, 1. - y1);
            let mut svg = format!("<defs><linearGradient id='title-fill' x1='{x1}' y1='{y1}' x2='{x2}' y2='{y2}'>");
            for stop in stops {
                let _ = write!(svg, "<stop offset='{}' stop-color='{}'/>", stop.position, stop.color);
            }
            svg.push_str("</linearGradient></defs>");
            Some(svg)
        }
        TitleFill::Texture { image } => Some(format!(
            "<defs><pattern id='title-fill' patternUnits='userSpaceOnUse' width='128' height='128'><image width='128' height='128' preserveAspectRatio='xMidYMid slice' xlink:href='{image}'/></pattern></defs>"
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::render::{
        title_svg::title_svg,
        titles::{rasterized_title, system_font_options},
    };
    use crate::{Title, TitleFillStop as GradientStop};

    fn pixels(fill: TitleFill) -> Vec<u8> {
        let mut title = Title::preset("plain".into());
        title.text = "MMMM".into();
        title.font_size = 200.;
        title.format.fill = Some(fill);
        title.format.fill_opacity = Some(0.5);
        let saved = serde_json::to_string(&title).unwrap();
        let loaded = serde_json::from_str::<Title>(&saved).unwrap();
        loaded.format.validate().unwrap();
        let svg = title_svg(&loaded, 640, 360);
        rasterized_title(&svg, &system_font_options())
            .unwrap()
            .take()
    }

    #[test]
    fn gradient_renders_both_colors_with_saved_opacity() {
        let stops = vec![
            GradientStop {
                position: 0.,
                color: "#ff0000".into(),
            },
            GradientStop {
                position: 1.,
                color: "#0000ff".into(),
            },
        ];
        let bytes = pixels(TitleFill::Gradient { angle: 0., stops });
        let mut ink = bytes.chunks_exact(4).filter(|p| p[3] >= 125);
        assert!(ink.clone().any(|p| p[0] > 90 && p[2] < 38));
        assert!(ink.any(|p| p[2] > 90 && p[0] < 38));
        assert!(bytes.chunks_exact(4).all(|p| p[3] <= 128));
    }

    #[test]
    fn texture_renders_embedded_pixels_after_reload() {
        let tile = include_bytes!("../../../../src/features/colorPicker/prism-foil.jpg");
        use base64::{engine::general_purpose::STANDARD, Engine};
        let image = format!("data:image/jpeg;base64,{}", STANDARD.encode(tile));
        let bytes = pixels(TitleFill::Texture { image });
        let colors: std::collections::HashSet<_> = bytes
            .chunks_exact(4)
            .filter(|p| p[3] >= 125)
            .map(|p| [p[0], p[1], p[2]])
            .collect();
        assert!(colors.len() > 100);
        assert!(TitleFill::Texture {
            image: "file:///missing.jpg".into()
        }
        .validate()
        .is_err());
    }
}
