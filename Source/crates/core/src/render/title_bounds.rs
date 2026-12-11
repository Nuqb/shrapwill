//! Finds the part of a rendered title that holds anything visible, so export does not
//! carry a full transparent frame for one line of text.
use super::{picture_motion::Rect, plan::RenderClip};
use resvg::tiny_skia::Pixmap;

/// The visible area of a title's still image, in its own pixels. `None` when the layer is
/// not such an image or its picture is changed before it is placed.
pub(super) fn visible(rc: &RenderClip) -> Option<Rect> {
    let props = &rc.clip.props;
    rc.clip.title.as_ref()?;
    let cropped = [
        props.crop_left,
        props.crop_right,
        props.crop_top,
        props.crop_bottom,
    ]
    .iter()
    .any(|edge| *edge != 0.);
    if cropped || props.video.flip_horizontal || props.video.flip_vertical {
        return None;
    }
    let image = Pixmap::load_png(&rc.source).ok()?;
    if (image.width(), image.height()) != (rc.width, rc.height) {
        return None;
    }
    opaque_area(&image)
}

/// The smallest rectangle holding every pixel that is not fully transparent.
fn opaque_area(image: &Pixmap) -> Option<Rect> {
    let width = image.width() as usize;
    let (mut left, mut right, mut top, mut bottom) = (width, 0, None, 0);
    for (y, row) in image.pixels().chunks_exact(width).enumerate() {
        let Some(first) = row.iter().position(|pixel| pixel.alpha() > 0) else {
            continue;
        };
        let last = row.iter().rposition(|pixel| pixel.alpha() > 0)?;
        left = left.min(first);
        right = right.max(last + 1);
        top.get_or_insert(y);
        bottom = y + 1;
    }
    let top = top?;
    Some(Rect {
        x: left as i64,
        y: top as i64,
        width: (right - left) as i64,
        height: (bottom - top) as i64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use resvg::tiny_skia::{Color, Paint, PathBuilder, Transform};

    #[test]
    fn finds_the_visible_pixels_and_nothing_in_a_blank_title() {
        let mut image = Pixmap::new(64, 32).unwrap();
        assert!(opaque_area(&image).is_none());
        let mut paint = Paint::default();
        paint.set_color(Color::from_rgba8(255, 0, 0, 40));
        let mut path = PathBuilder::new();
        path.push_rect(resvg::tiny_skia::Rect::from_xywh(10., 20., 30., 5.).unwrap());
        image.fill_path(
            &path.finish().unwrap(),
            &paint,
            Default::default(),
            Transform::identity(),
            None,
        );
        let area = opaque_area(&image).unwrap();
        assert_eq!((area.x, area.y, area.width, area.height), (10, 20, 30, 5));
    }
}
