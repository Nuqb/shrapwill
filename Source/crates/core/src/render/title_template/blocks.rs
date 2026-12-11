//! Whole-text animations: slides behind the text's own edges, wipes and zooms.
//!
//! A block animator maps the layer's reveal amount (0 hidden, 1 fully shown) to one state for
//! the whole text. Offsets are fractions of the text area, so a slide of 1 moves the text
//! fully past its own edge. Out animations run the same animator with the reveal falling.
//! Like the per-character animators, these are Shrapwill designs that follow each preset's
//! named behavior.
use std::fmt::Write;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BlockState {
    pub opacity: f64,
    /// Offset as a fraction of the text area's width and height.
    pub dx: f64,
    pub dy: f64,
    /// Scale about the text area's center.
    pub scale: f64,
    /// Hide whatever moves outside the text area.
    pub clip: bool,
    /// Left-to-right reveal: the shown fraction of the area and the soft edge's width.
    pub wipe: Option<Wipe>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Wipe {
    pub progress: f64,
    pub feather: f64,
}

impl BlockState {
    pub const SHOWN: Self = Self {
        opacity: 1.,
        dx: 0.,
        dy: 0.,
        scale: 1.,
        clip: false,
        wipe: None,
    };
}

/// Reveal amount to the text's state.
pub type BlockAnimator = fn(f64) -> BlockState;

/// Ids are the stored preset codes; the comments give each preset's name.
const REGISTRY: &[(&str, BlockAnimator)] = &[
    // Left Dir Insert
    ("0A6EE4AB-01BC-4D82-AA52-03FFA6F708DC", insert_from_left),
    // Erase
    ("667A322D-7351-44fd-AACC-17B0F766DA5F", erase),
    // Up Dir Insert
    ("C6163B42-A2C4-45E2-8D5F-347A0CCC2631", insert_from_below),
    // Round zoom out
    ("97D5B991-903E-43bc-9B03-A808F74692D3", round_zoom_out),
    // LinearWipe
    ("FD4A4891-4E1C-4e05-B290-8195CC55E8C5", linear_wipe),
    // Down Dir Insert
    ("8C3B822D-8C59-4A7B-AF96-56E280CFB7C0", insert_from_above),
    // Push
    ("925C36FB-9EE1-4fca-899F-549D8328F2DC", push),
    // Right Dir Insert
    ("13C68E5A-746D-4645-8A84-52CBBB7F113B", insert_from_right),
];

pub fn block_animator(id: &str) -> Option<BlockAnimator> {
    REGISTRY
        .iter()
        .find(|(known, _)| known.eq_ignore_ascii_case(id))
        .map(|(_, animator)| *animator)
}

/// Ids of the whole-text animators.
pub fn ids() -> impl Iterator<Item = &'static str> {
    REGISTRY.iter().map(|(id, _)| *id)
}

fn ease_out_cubic(s: f64) -> f64 {
    1. - (1. - s.clamp(0., 1.)).powi(3)
}
fn ease_in_out(s: f64) -> f64 {
    let s = s.clamp(0., 1.);
    s * s * (3. - 2. * s)
}

fn slide(dx: f64, dy: f64) -> BlockState {
    BlockState {
        dx,
        dy,
        clip: true,
        ..BlockState::SHOWN
    }
}
/// The text slides in rightward from behind its left edge.
fn insert_from_left(reveal: f64) -> BlockState {
    slide(ease_in_out(reveal) - 1., 0.)
}
/// The text slides in leftward from behind its right edge.
fn insert_from_right(reveal: f64) -> BlockState {
    slide(1. - ease_in_out(reveal), 0.)
}
/// The text rises from behind its bottom edge.
fn insert_from_below(reveal: f64) -> BlockState {
    slide(0., 1. - ease_in_out(reveal))
}
/// The text drops from behind its top edge.
fn insert_from_above(reveal: f64) -> BlockState {
    slide(0., ease_in_out(reveal) - 1.)
}
/// A quick slide in from the left that eases into place.
fn push(reveal: f64) -> BlockState {
    slide(ease_out_cubic(reveal) - 1., 0.)
}
fn wiped(reveal: f64, feather: f64) -> BlockState {
    BlockState {
        wipe: Some(Wipe {
            progress: reveal.clamp(0., 1.),
            feather,
        }),
        ..BlockState::SHOWN
    }
}
/// A wide, soft-edged reveal from left to right.
fn erase(reveal: f64) -> BlockState {
    wiped(reveal, 0.6)
}
/// A soft-edged reveal from left to right.
fn linear_wipe(reveal: f64) -> BlockState {
    wiped(reveal, 0.15)
}
/// The text shrinks from a larger size into place while fading in.
fn round_zoom_out(reveal: f64) -> BlockState {
    BlockState {
        opacity: reveal.clamp(0., 1.),
        scale: 1. + 1.5 * (1. - ease_out_cubic(reveal)),
        ..BlockState::SHOWN
    }
}

/// Wraps text markup in the states' masks and transforms, innermost first.
/// `area` is the text's padded box `[x, y, width, height]` in content coordinates.
pub(super) fn wrap(mut body: String, states: &[BlockState], area: [f64; 4]) -> String {
    let [x, y, w, h] = area;
    let (cx, cy) = (x + w / 2., y + h / 2.);
    for (index, state) in states.iter().enumerate() {
        if state.opacity <= 0.001 || state.wipe.is_some_and(|wipe| wipe.progress <= 0.) {
            return String::new();
        }
        let moved = format!(
            "<g opacity='{}' transform='translate({} {}) scale({}) translate({} {})'>{body}</g>",
            state.opacity.min(1.),
            cx + state.dx * w,
            cy + state.dy * h,
            state.scale.max(0.),
            -cx,
            -cy
        );
        body = match (state.clip, state.wipe.filter(|wipe| wipe.progress < 1.)) {
            (_, Some(wipe)) => masked(&moved, wipe, area, index),
            (true, None) => clipped(&moved, area, index),
            (false, None) => moved,
        };
    }
    body
}

fn rect(area: [f64; 4]) -> String {
    let [x, y, w, h] = area;
    format!("x='{x}' y='{y}' width='{w}' height='{h}'")
}

fn clipped(body: &str, area: [f64; 4], index: usize) -> String {
    format!(
        "<defs><clipPath id='tt-block-clip-{index}' clipPathUnits='userSpaceOnUse'><rect {}/></clipPath></defs><g clip-path='url(#tt-block-clip-{index})'>{body}</g>",
        rect(area)
    )
}

/// A luminance mask whose white part grows left to right with a soft edge.
fn masked(body: &str, wipe: Wipe, area: [f64; 4], index: usize) -> String {
    let [x, _, w, _] = area;
    let edge = wipe.progress * (1. + wipe.feather);
    let (solid, clear) = ((edge - wipe.feather).clamp(0., 1.), edge.clamp(0., 1.));
    let mut svg = format!(
        "<defs><linearGradient id='tt-block-wipe-{index}' gradientUnits='userSpaceOnUse' x1='{x}' y1='0' x2='{}' y2='0'>",
        x + w
    );
    let _ = write!(
        svg,
        "<stop offset='{solid}' stop-color='#ffffff'/><stop offset='{clear}' stop-color='#000000'/></linearGradient>"
    );
    let _ = write!(
        svg,
        "<mask id='tt-block-mask-{index}' maskUnits='userSpaceOnUse' {0}><rect {0} fill='url(#tt-block-wipe-{index})'/></mask></defs>",
        rect(area)
    );
    let _ = write!(svg, "<g mask='url(#tt-block-mask-{index})'>{body}</g>");
    svg
}
