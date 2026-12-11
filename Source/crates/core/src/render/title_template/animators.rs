//! Per-character text animators addressed by template animation id.
//!
//! Each animator maps a character's position in the text and the layer's reveal amount
//! (0 hidden, 1 fully shown) to a glyph state. Out animations run the same animator with the
//! reveal amount falling toward zero. The motions are Shrapwill designs that follow each
//! preset's named behavior; they are not frame-exact reproductions.
use std::f64::consts::PI;

/// Glyph offsets are in em units of the glyph's font size; rotation is in degrees.
/// `stretch_x` scales the glyph horizontally only (negative values mirror it).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GlyphState {
    pub opacity: f64,
    pub dx: f64,
    pub dy: f64,
    pub scale: f64,
    pub rotation: f64,
    pub stretch_x: f64,
    pub blur: f64,
}

impl GlyphState {
    pub const SHOWN: Self = Self {
        opacity: 1.,
        dx: 0.,
        dy: 0.,
        scale: 1.,
        rotation: 0.,
        stretch_x: 1.,
        blur: 0.,
    };
    pub(super) fn blur_attribute(&self, size: f64) -> String {
        if self.blur <= 0.001 {
            String::new()
        } else {
            format!("filter='blur({:.2}px)'", (self.blur * size).min(100.))
        }
    }
    fn faded(opacity: f64) -> Self {
        Self {
            opacity,
            ..Self::SHOWN
        }
    }
}

/// `(index, count, reveal)` to the glyph's state.
pub type Animator = fn(usize, usize, f64) -> GlyphState;

/// Registry of supported animator ids, ordered by how often title designs use them.
/// Ids without a preset code are the animation's stored name.
const REGISTRY: &[(&str, Animator)] = &[
    ("MG_2d_09", appearing_verbatim),
    ("Type Writer", typewriter_appears),
    ("MG_2d_41", center_gradually_appears),
    ("MG_2d_40", wavy_appearance),
    ("MG_2d_05", typewriter_appears),
    ("MG_2d_01", typewriter_pops_out),
    ("MG_2d_02", jump_from_below),
    ("MG_2d_32", random_flashing_in),
    ("MG_2d_20", enlarge_and_pop_out),
    ("MG_2d_08", typewriter_upwards),
    ("MG_2d_21", single_character_gathers),
    ("MG_2d_06", characters_flash_in),
    ("MG_2d_04", single_word_enlargement),
    ("MG_2d_22", verbatim_enlargement),
    ("MG_2d_25", fluctuation_amplification),
    ("MG_2d_33", fade_in_shake),
    ("MG_2d_23", vertical_rotation_appears),
    ("MG_2d_42", left_side_flips_in),
    ("MG_2d_10", rotate_downwards),
    ("MG_2d_11", lower_left_rotation),
    ("MG_2d_12", right_rotation),
    ("MG_2d_34", scatter_and_fly),
    ("Cinema style", cinema),
    ("Ease Shift Up", ease_shift),
    ("Literal Shift Up", letter_shift),
    ("RichTick", rich_tick),
    ("Raise Up", raise_up),
    ("Drop Down", drop_down),
    ("TypeWriteBounce", write_bounce),
    ("Wavy style", wave_scale),
    ("Random", random_blur),
    ("MG_2d_13", forward_rotation_appears),
    ("MG_2d_15", upward_flip),
    ("MG_2d_16", upper_left_flip_appears),
    ("MG_2d_43", page_roll_in),
    ("MG_2d_07", lightning_flashes),
    ("Char_Cursor_02", typewriter_appears),
    ("Random 2", overlapping_fade),
    ("Doomo Design", boat_design),
    ("String Blur", string_blur),
    ("Quick Single Blur", single_blur),
    ("B817DCA8-C55C-4417-AD6D-95FE79D3DC55", blur_text),
    ("651758B8-2E50-49EA-ADB1-9B2DB30C7908", text_slide),
    ("58C94965-4442-4E22-8E69-380C4D1884B9", wiggly_landing),
];

pub fn animator(id: &str) -> Option<Animator> {
    REGISTRY
        .iter()
        .find(|(known, _)| known.eq_ignore_ascii_case(id))
        .map(|(_, animator)| *animator)
}

/// Ids of the per-character animators.
pub fn ids() -> impl Iterator<Item = &'static str> {
    REGISTRY.iter().map(|(id, _)| *id)
}

/// Local 0..1 progress of one character when characters start in sequence.
/// `window` is the fraction of the whole reveal that each character takes.
fn staggered(rank: f64, count: usize, reveal: f64, window: f64) -> f64 {
    if reveal >= 1. {
        // Exact, so every character settles despite rounding in the start times.
        return 1.;
    }
    let window = window.clamp(1e-6, 1.);
    let start = if count > 1 {
        rank / (count - 1) as f64 * (1. - window)
    } else {
        0.
    };
    ((reveal - start) / window).clamp(0., 1.)
}
fn sequential(index: usize, count: usize, reveal: f64, window: f64) -> f64 {
    staggered(index as f64, count, reveal, window)
}
fn ease_out_cubic(s: f64) -> f64 {
    1. - (1. - s).powi(3)
}

fn lower_left_rotation(i: usize, n: usize, p: f64) -> GlyphState {
    let t = sequential(i, n, p, 0.58);
    let r = 1. - ease_out_cubic(t);
    GlyphState {
        opacity: quick_fade(t),
        dx: -1.8 * r,
        dy: 1.6 * r,
        rotation: -180. * r,
        ..GlyphState::SHOWN
    }
}
fn right_rotation(i: usize, n: usize, p: f64) -> GlyphState {
    let t = sequential(n.saturating_sub(i + 1), n, p, 0.58);
    let r = 1. - ease_out_cubic(t);
    GlyphState {
        opacity: quick_fade(t),
        dx: 1.8 * r,
        dy: 0.5 * r,
        rotation: 180. * r,
        ..GlyphState::SHOWN
    }
}
fn scatter_and_fly(i: usize, n: usize, p: f64) -> GlyphState {
    let t = staggered(shuffled_rank(i, n), n, p, 0.75);
    let r = 1. - ease_out_cubic(t);
    GlyphState {
        opacity: quick_fade(t),
        scale: t,
        dx: (noise(i, 21) - 0.5) * 6. * r,
        dy: (noise(i, 22) - 0.5) * 6. * r,
        ..GlyphState::SHOWN
    }
}
fn cinema(_: usize, _: usize, p: f64) -> GlyphState {
    GlyphState {
        opacity: p,
        stretch_x: p,
        ..GlyphState::SHOWN
    }
}
fn ease_shift(_: usize, _: usize, p: f64) -> GlyphState {
    GlyphState {
        opacity: p,
        dy: 1. - ease_out_cubic(p),
        ..GlyphState::SHOWN
    }
}
fn letter_shift(i: usize, n: usize, p: f64) -> GlyphState {
    ease_shift(i, n, sequential(i, n, p, 0.32))
}
fn rich_tick(i: usize, n: usize, p: f64) -> GlyphState {
    let t = sequential(i, n, p, 0.25);
    GlyphState {
        opacity: t,
        dy: (1. - t) * (t * PI * 2.).cos(),
        ..GlyphState::SHOWN
    }
}
fn raise_up(i: usize, n: usize, p: f64) -> GlyphState {
    let t = sequential(i, n, p, 0.5);
    GlyphState {
        opacity: t,
        dy: 1. - ease_out_back(t),
        ..GlyphState::SHOWN
    }
}
fn drop_down(i: usize, n: usize, p: f64) -> GlyphState {
    let t = sequential(i, n, p, 0.5);
    GlyphState {
        opacity: t,
        dy: (ease_out_back(t) - 1.) * 2.,
        ..GlyphState::SHOWN
    }
}
fn write_bounce(i: usize, n: usize, p: f64) -> GlyphState {
    let t = sequential(i, n, p, 0.36);
    GlyphState {
        opacity: quick_fade(t),
        dy: -(t * 2. * PI).sin().abs() * (1. - t),
        ..GlyphState::SHOWN
    }
}
fn wave_scale(i: usize, n: usize, p: f64) -> GlyphState {
    let t = sequential(i, n, p, 0.5);
    GlyphState {
        opacity: t,
        scale: ease_out_back(t),
        ..GlyphState::SHOWN
    }
}
fn random_blur(i: usize, n: usize, p: f64) -> GlyphState {
    let t = staggered(shuffled_rank(i, n), n, p, 0.4);
    GlyphState {
        opacity: t,
        blur: (1. - t) * 0.4,
        dx: (1. - t) * (noise(i, 31) - 0.5),
        dy: (1. - t) * (noise(i, 32) - 0.5),
        ..GlyphState::SHOWN
    }
}
fn ease_out_back(s: f64) -> f64 {
    let c = 1.70158;
    1. + (c + 1.) * (s - 1.).powi(3) + c * (s - 1.).powi(2)
}
/// Deterministic 0..1 value per character, stable across frames.
fn noise(index: usize, salt: u64) -> f64 {
    let mut x = (index as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ salt;
    x ^= x >> 31;
    x = x.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    x ^= x >> 29;
    (x % 10_000) as f64 / 10_000.
}
/// Rank of a character in a shuffled order, spread over `0..count`.
fn shuffled_rank(index: usize, count: usize) -> f64 {
    let key = noise(index, 0x51);
    (0..count).filter(|other| noise(*other, 0x51) < key).count() as f64
}

/// Characters fade in one after another.
fn appearing_verbatim(index: usize, count: usize, reveal: f64) -> GlyphState {
    GlyphState::faded(sequential(index, count, reveal, 0.15))
}
/// Characters appear from the middle outward while growing to full size.
fn center_gradually_appears(index: usize, count: usize, reveal: f64) -> GlyphState {
    let middle = (count as f64 - 1.) / 2.;
    let distance = (index as f64 - middle).abs() / middle.max(1.);
    let local = staggered(distance * (count - 1).max(1) as f64, count, reveal, 0.35);
    GlyphState {
        opacity: local,
        scale: 0.6 + 0.4 * ease_out_cubic(local),
        ..GlyphState::SHOWN
    }
}
/// Characters rise into place with alternating wave offsets.
fn wavy_appearance(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.4);
    let remaining = 1. - ease_out_cubic(local);
    let side = if index.is_multiple_of(2) { 1. } else { -1. };
    GlyphState {
        opacity: local,
        dy: remaining * 0.6 * side * (local * PI).cos().abs().max(0.3),
        ..GlyphState::SHOWN
    }
}
/// Characters switch on one at a time, like typing.
fn typewriter_appears(index: usize, count: usize, reveal: f64) -> GlyphState {
    let shown = reveal * count as f64 > index as f64 + 1e-9;
    GlyphState::faded(if shown && reveal > 0. { 1. } else { 0. })
}
/// Typed characters pop slightly past full size and settle.
fn typewriter_pops_out(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.25);
    GlyphState {
        opacity: (local * 3.).min(1.),
        scale: ease_out_back(local).max(0.),
        ..GlyphState::SHOWN
    }
}
/// Characters jump up from below the line with a small overshoot.
fn jump_from_below(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.35);
    GlyphState {
        opacity: (local * 2.).min(1.),
        dy: (1. - ease_out_back(local)) * 1.2,
        ..GlyphState::SHOWN
    }
}
/// Characters flicker on in a scattered order.
fn random_flashing_in(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = staggered(shuffled_rank(index, count), count, reveal, 0.3);
    let flicker = 0.5 + 0.5 * (local * 6. * PI).cos();
    GlyphState::faded(if local >= 1. { 1. } else { local * flicker })
}
/// Characters shrink from three times their size into place.
fn enlarge_and_pop_out(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.3);
    GlyphState {
        opacity: local,
        scale: 1. + 2. * (1. - ease_out_cubic(local)),
        ..GlyphState::SHOWN
    }
}
/// Typed characters slide up into the line as they appear.
fn typewriter_upwards(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.2);
    GlyphState {
        opacity: local,
        dy: (1. - ease_out_cubic(local)) * 0.6,
        ..GlyphState::SHOWN
    }
}
/// Characters fly in from scattered positions and gather into the line.
fn single_character_gathers(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.5);
    let remaining = 1. - ease_out_cubic(local);
    GlyphState {
        opacity: local,
        dx: remaining * (noise(index, 1) - 0.5) * 6.,
        dy: remaining * (noise(index, 2) - 0.5) * 4.,
        rotation: remaining * (noise(index, 3) - 0.5) * 180.,
        ..GlyphState::SHOWN
    }
}
/// Characters switch on abruptly in a scattered order.
fn characters_flash_in(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = staggered(shuffled_rank(index, count), count, reveal, 0.1);
    GlyphState::faded(if local >= 0.5 { 1. } else { 0. })
}
/// Characters fade in one after another with long, overlapping fades.
fn overlapping_fade(index: usize, count: usize, reveal: f64) -> GlyphState {
    GlyphState::faded(sequential(index, count, reveal, 0.45))
}
fn soft_glyph(progress: f64, blur: f64, zoom: f64) -> GlyphState {
    GlyphState {
        opacity: progress,
        blur: blur * (1. - progress),
        scale: 1. + zoom * (1. - progress),
        ..GlyphState::SHOWN
    }
}
fn boat_design(i: usize, n: usize, p: f64) -> GlyphState {
    soft_glyph(sequential(i, n, p, 0.45), 0.4, 2.)
}
fn single_blur(i: usize, n: usize, p: f64) -> GlyphState {
    soft_glyph(sequential(i, n, p, 0.45), 1., 0.)
}
fn string_blur(_: usize, _: usize, p: f64) -> GlyphState {
    soft_glyph(p, 0.4, 0.)
}
fn blur_text(i: usize, n: usize, p: f64) -> GlyphState {
    let local = ((p * (n as f64 + 1.) - i as f64) / 2.).clamp(0., 1.);
    soft_glyph(local, 0.25, 0.)
}
fn text_slide(i: usize, n: usize, p: f64) -> GlyphState {
    let u = 1. - sequential(i, n, p, 0.7);
    let tail = u * u * (0.6 + 0.4 * u);
    GlyphState {
        opacity: 1. - tail,
        dx: 1.1 * tail,
        scale: 1. - 0.4 * tail,
        ..GlyphState::SHOWN
    }
}
fn wiggly_landing(i: usize, n: usize, p: f64) -> GlyphState {
    let local = (p / 0.95 * (1. + 0.12 * (n - 1) as f64) - 0.12 * i as f64).clamp(0., 1.);
    if local < 0.72 {
        let fall = (local / 0.72).powi(2);
        return GlyphState {
            dy: -2.2 * (1. - fall),
            opacity: fall,
            ..GlyphState::SHOWN
        };
    }
    let hump = ((local - 0.72) / 0.28 * PI).sin();
    let side = if i.is_multiple_of(2) { 1. } else { -1. };
    GlyphState {
        dy: -0.45 * hump,
        dx: 0.15 * side * hump,
        rotation: (0.32 * side * hump).to_degrees(),
        ..GlyphState::SHOWN
    }
}
/// Opacity that reaches full a little before the motion settles.
fn quick_fade(local: f64) -> f64 {
    (local * 2.).min(1.)
}
/// Every character grows from small in its own place, nearly together.
fn single_word_enlargement(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.85);
    GlyphState {
        opacity: quick_fade(local),
        scale: 0.2 + 0.8 * ease_out_cubic(local),
        ..GlyphState::SHOWN
    }
}
/// Characters grow from nothing one after another.
fn verbatim_enlargement(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.3);
    GlyphState {
        opacity: quick_fade(local),
        scale: ease_out_cubic(local),
        ..GlyphState::SHOWN
    }
}
/// Characters pop up in a scattered order with a vertical wobble that dies away.
fn fluctuation_amplification(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = staggered(shuffled_rank(index, count), count, reveal, 0.4);
    let side = if index.is_multiple_of(2) { 1. } else { -1. };
    GlyphState {
        opacity: quick_fade(local),
        dy: (1. - local) * (local * 3. * PI).sin() * 0.3 * side,
        scale: ease_out_back(local).max(0.),
        ..GlyphState::SHOWN
    }
}
/// The line fades in while its characters shake and settle.
fn fade_in_shake(index: usize, _count: usize, reveal: f64) -> GlyphState {
    let remaining = 1. - reveal.clamp(0., 1.);
    let phase = (reveal * 10. + noise(index, 4) * 2.) * PI;
    GlyphState {
        opacity: reveal.clamp(0., 1.),
        dx: remaining * phase.sin() * 0.15,
        dy: remaining * phase.cos() * 0.08,
        ..GlyphState::SHOWN
    }
}
/// Characters turn in about their vertical axis, from the last character to the first.
fn vertical_rotation_appears(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(count.saturating_sub(index + 1), count, reveal, 0.4);
    GlyphState {
        opacity: quick_fade(local),
        stretch_x: ease_out_cubic(local),
        ..GlyphState::SHOWN
    }
}
/// Characters flip over from mirrored to facing forward, in a scattered order.
fn left_side_flips_in(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = staggered(shuffled_rank(index, count), count, reveal, 0.4);
    GlyphState {
        opacity: quick_fade(local),
        stretch_x: -(ease_out_cubic(local) * PI).cos(),
        ..GlyphState::SHOWN
    }
}
/// Characters roll down from above into the line, like pages turning.
fn page_roll_in(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.35);
    let remaining = 1. - ease_out_cubic(local);
    GlyphState {
        opacity: quick_fade(local),
        dy: -remaining * 1.2,
        rotation: -remaining * 90.,
        ..GlyphState::SHOWN
    }
}
/// Characters tumble forward into place from the right, growing as they land.
fn forward_rotation_appears(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.4);
    let remaining = 1. - ease_out_cubic(local);
    GlyphState {
        opacity: quick_fade(local),
        dx: remaining * 0.8,
        dy: -remaining * 0.4,
        scale: 1. - 0.6 * remaining,
        rotation: -remaining * 270.,
        ..GlyphState::SHOWN
    }
}
/// Characters flip in from the upper left.
fn upper_left_flip_appears(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.4);
    let remaining = 1. - ease_out_cubic(local);
    GlyphState {
        opacity: quick_fade(local),
        dx: -remaining * 0.8,
        dy: -remaining * 0.8,
        rotation: -remaining * 120.,
        stretch_x: (remaining * PI / 2.).cos(),
        ..GlyphState::SHOWN
    }
}
/// Characters spin and drop away, the last character first when played out.
fn rotate_downwards(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.4);
    let remaining = 1. - local;
    GlyphState {
        opacity: quick_fade(local),
        dx: remaining * remaining * 0.5,
        dy: remaining * remaining * 3.,
        rotation: remaining * 150.,
        ..GlyphState::SHOWN
    }
}
/// Characters flip upward and away while shrinking.
fn upward_flip(index: usize, count: usize, reveal: f64) -> GlyphState {
    let local = sequential(index, count, reveal, 0.4);
    let remaining = 1. - local;
    GlyphState {
        opacity: local,
        dy: -remaining * remaining * 2.,
        scale: 1. - 0.5 * remaining,
        rotation: -remaining * 180.,
        ..GlyphState::SHOWN
    }
}
/// The whole line flickers like lightning while it fades.
fn lightning_flashes(index: usize, _count: usize, reveal: f64) -> GlyphState {
    let reveal = reveal.clamp(0., 1.);
    let lit = ((reveal * 12. + noise(index, 7)).floor() as i64) % 2 == 0;
    GlyphState::faded(if reveal >= 1. || lit {
        reveal
    } else {
        reveal * 0.35
    })
}
