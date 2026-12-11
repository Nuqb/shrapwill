//! Export rasterization of frame-anchored clip masks (split-screen cells).
//!
//! Each render interval writes one PNG per distinct mask shape and a concat
//! script that holds each shape for its frames. The video chain multiplies the
//! positioned layer's alpha by that stream (`video::chain`).
use super::plan::RenderClip;
use crate::{MaskShape, Project};
use resvg::tiny_skia::{Color, FillRule, Paint, PathBuilder, Pixmap, Transform};
use std::{
    fmt::Write as _,
    fs,
    path::{Path, PathBuf},
};

/// Paints a mask shape: white with alpha equal to its coverage times opacity.
pub(crate) fn rasterize(shape: &MaskShape<'_>, (width, height): (u32, u32)) -> Option<Pixmap> {
    let mut pixmap = Pixmap::new(width.max(1), height.max(1))?;
    let mut builder = PathBuilder::new();
    for path in shape.paths.iter().filter(|p| p.len() >= 3) {
        builder.move_to(path[0][0] as f32, path[0][1] as f32);
        for point in &path[1..] {
            builder.line_to(point[0] as f32, point[1] as f32);
        }
        builder.close();
    }
    let opacity = shape.opacity.clamp(0., 1.) as f32;
    if let Some(path) = builder.finish().filter(|_| opacity > 0.) {
        let mut paint = Paint::default();
        paint.set_color(Color::from_rgba(1., 1., 1., opacity)?);
        paint.anti_alias = true;
        let scale = Transform::from_scale(width as f32, height as f32);
        pixmap.fill_path(&path, &paint, FillRule::Winding, scale, None);
    }
    Some(pixmap)
}

pub(super) struct Request<'a> {
    pub clip: &'a RenderClip,
    pub project: &'a Project,
    pub start: i64,
    pub end: i64,
    pub size: (u32, u32),
    pub directory: &'a Path,
    /// Distinguishes files of layers rendered in the same directory.
    pub label: &'a str,
}

/// Writes the interval's mask frames; returns the concat script for a masked clip.
pub(super) fn prepare(request: &Request<'_>) -> Result<Option<PathBuf>, String> {
    let Some(mask) = &request.clip.clip.props.mask else {
        return Ok(None);
    };
    let fps = &request.project.fps;
    let clip_start = request.clip.clip.start;
    // Runs of identical shapes: (shape, frame count).
    let mut runs: Vec<(MaskShape<'_>, i64)> = vec![];
    for frame in request.start..request.end.max(request.start + 1) {
        let shape = mask.at(fps.seconds(frame - clip_start));
        match runs.last_mut() {
            Some((last, count)) if *last == shape => *count += 1,
            _ => runs.push((shape, 1)),
        }
    }
    let mut script = String::from("ffconcat version 1.0\n");
    let mut last_file = String::new();
    for (index, (shape, frames)) in runs.iter().enumerate() {
        let name = format!("mask-{}-{index:04}.png", request.label);
        let pixmap = rasterize(shape, request.size).ok_or("Could not draw a clip mask.")?;
        let bytes = pixmap.encode_png().map_err(|e| e.to_string())?;
        fs::write(request.directory.join(&name), bytes).map_err(|e| e.to_string())?;
        // The final shape holds an extra second so the mask never ends before the layer.
        let extra = if index + 1 == runs.len() { 1. } else { 0. };
        let _ = writeln!(
            script,
            "file '{name}'\nduration {:.9}",
            fps.seconds(*frames) + extra
        );
        last_file = name;
    }
    // The concat demuxer needs the last file repeated to honor its duration.
    let _ = writeln!(script, "file '{last_file}'");
    let file = request
        .directory
        .join(format!("mask-{}.ffconcat", request.label));
    fs::write(&file, script).map_err(|e| e.to_string())?;
    Ok(Some(file))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::MaskKey;
    use std::borrow::Cow;

    #[test]
    fn paints_coverage_inside_polygons_only() {
        let paths = vec![vec![[0., 0.], [0.5, 0.], [0.5, 1.], [0., 1.]]];
        let shape = MaskShape {
            opacity: 1.,
            paths: Cow::Owned(paths),
        };
        let pixmap = rasterize(&shape, (8, 4)).unwrap();
        assert_eq!(pixmap.pixel(1, 1).unwrap().alpha(), 255);
        assert_eq!(pixmap.pixel(6, 1).unwrap().alpha(), 0);
        let faded = MaskShape {
            opacity: 0.5,
            ..shape
        };
        let alpha = rasterize(&faded, (8, 4))
            .unwrap()
            .pixel(1, 1)
            .unwrap()
            .alpha();
        assert!((126..=129).contains(&alpha));
    }

    #[test]
    fn writes_one_frame_per_distinct_shape() {
        let directory = std::env::temp_dir().join(format!("shrapwill-mask-{}", crate::model::id()));
        fs::create_dir_all(&directory).unwrap();
        let square = |x: f64| vec![vec![[x, 0.], [x + 0.5, 0.], [x + 0.5, 1.], [x, 1.]]];
        let project = Project {
            fps: crate::FrameRate { num: 10, den: 1 },
            ..Default::default()
        };
        let mut clip = crate::Clip {
            id: "c".into(),
            media_id: None,
            name: String::new(),
            start: 10,
            duration: 30,
            source_in: 0.,
            link: None,
            audio_enabled: false,
            props: Default::default(),
            title: None,
            transition: None,
        };
        clip.props.mask = Some(Box::new(crate::ClipMask {
            keys: vec![
                MaskKey {
                    at: 0.,
                    opacity: 1.,
                    paths: square(0.),
                },
                MaskKey {
                    at: 1.,
                    opacity: 1.,
                    paths: square(0.),
                },
                MaskKey {
                    at: 1.1,
                    opacity: 1.,
                    paths: square(0.5),
                },
            ],
        }));
        let render = RenderClip {
            clip,
            track_id: "t".into(),
            kind: "video".into(),
            source: String::new(),
            width: 8,
            height: 4,
            audible: false,
            preview_ready: true,
        };
        let script = prepare(&Request {
            clip: &render,
            project: &project,
            start: 10,
            end: 40,
            size: (8, 4),
            directory: &directory,
            label: "0",
        })
        .unwrap()
        .unwrap();
        let text = fs::read_to_string(script).unwrap();
        // Frames 0..=10 hold the first square, then the second holds (its file repeats last).
        assert_eq!(text.matches(".png'").count(), 3);
        assert!(text.contains("duration 2.900000000"));
        assert!(text.contains("duration 1.100000000"));
        let _ = fs::remove_dir_all(directory);
    }
}
