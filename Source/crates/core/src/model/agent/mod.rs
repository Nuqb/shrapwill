//! Reference material and helpers for the optional AI assistant.
//!
//! The assistant edits projects only through the same validated `Edit`s and
//! undo history as the interface. This module documents every edit and clip
//! property for it, and keeps that documentation complete: `edit_doc` matches
//! every `Edit` variant exhaustively, so a new variant does not compile until
//! it is documented, and the tests check that every documented example parses
//! and every serialized clip property has a description.
mod edit_docs;
mod patch;
mod property_docs;

pub use edit_docs::{edit_doc, EditDoc, FieldDoc, EDIT_DOCS};
pub use patch::{apply_properties_patch, merge_patch, normalize_edit};
pub use property_docs::{PropertyDoc, PROPERTY_DOCS};

#[cfg(test)]
mod tests;
