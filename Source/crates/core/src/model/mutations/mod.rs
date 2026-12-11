use super::*;
mod audio_level;
mod caption_tracks;
pub use caption_tracks::{caption_conflicts, CaptionPlacement};
mod creation;
mod links;
mod properties;
pub(super) use creation::{effect_layer_clip, layer_available};
pub(super) use properties::transition_placement;
mod retime;
mod text_defaults;
mod timeline;
mod titles;
mod tracks;
pub(super) fn apply(p: &mut Project, edit: Edit) -> Result<(), String> {
    match edit {
        Edit::ProjectSettings { width, height, fps } => {
            project_format::apply(p, width, height, fps)
        }
        Edit::Retime {
            id,
            asset,
            settings,
            ripple,
        } => retime::apply(p, id, asset, settings, ripple),
        Edit::SetAutoRipple { enabled } => {
            p.auto_ripple = enabled;
            Ok(())
        }
        Edit::SetConnectedClips { enabled } => {
            p.connected_clips = enabled;
            Ok(())
        }
        Edit::SetMagneticTimeline { enabled } => {
            p.magnetic_timeline = enabled;
            Ok(())
        }
        op @ (Edit::Rename { .. }
        | Edit::AddTrack { .. }
        | Edit::SetTextDefault { .. }
        | Edit::DeleteTracks { .. }
        | Edit::SetTrack { .. }) => tracks::apply(p, op),
        op @ (Edit::AddClip { .. }
        | Edit::AddTitle { .. }
        | Edit::AddCustomTitle { .. }
        | Edit::AddCaptions { .. }
        | Edit::AddTemplateTitle { .. }
        | Edit::AddSticker { .. }
        | Edit::AddEffectLayer { .. }) => creation::apply(p, op),
        op @ (Edit::Move { .. }
        | Edit::Trim { .. }
        | Edit::Split { .. }
        | Edit::TrimToPlayhead { .. }) => timeline::apply(p, op),
        op @ (Edit::Delete { .. } | Edit::DetachAudio { .. }) => links::apply(p, op),
        Edit::LevelClipsAudio { levels } => audio_level::apply(p, levels),
        Edit::InsertTemplate {
            name,
            start,
            assets,
            layers,
        } => super::templates::insert(
            p,
            super::templates::Insertion {
                name,
                start,
                assets,
                layers,
            },
        ),
        op @ (Edit::Properties { .. }
        | Edit::StyleCaptionTrack { .. }
        | Edit::ApplyTitleStyle { .. }
        | Edit::SetCaptionSpeaker { .. }
        | Edit::SetTitle { .. }
        | Edit::AlignTitle { .. }
        | Edit::SetTitleSlot { .. }
        | Edit::SetTransition { .. }
        | Edit::Relink { .. }
        | Edit::ReplaceMedia { .. }) => properties::apply(p, op),
    }
}
