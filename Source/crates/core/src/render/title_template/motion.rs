//! Text animation lookup: a template animation id names either a per-character animator or
//! a whole-text animator.
use super::animators::{self, Animator};
use super::blocks::{self, BlockAnimator};

#[derive(Clone)]
pub enum Motion {
    Glyph(Animator),
    Block(BlockAnimator),
    Cursor(std::sync::Arc<crate::CursorAnimation>),
}

pub fn motion(id: &str) -> Option<Motion> {
    if let Some(key) = id.strip_prefix("cursor:") {
        return crate::pack_motions()
            .iter()
            .find(|m| m.id == key && m.animator.as_deref() == Some(id))?
            .cursor
            .clone()
            .map(Motion::Cursor);
    }
    animators::animator(id)
        .map(Motion::Glyph)
        .or_else(|| blocks::block_animator(id).map(Motion::Block))
}

pub fn is_supported(id: &str) -> bool {
    motion(id).is_some()
}

/// Every animation id the renderer draws.
pub fn supported_ids() -> impl Iterator<Item = &'static str> {
    animators::ids().chain(blocks::ids())
}
