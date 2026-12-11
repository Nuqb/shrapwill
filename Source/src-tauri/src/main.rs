#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! Desktop entry point. IPC, persistence, jobs, and startup live in focused modules.
mod assistant;
mod commands;
mod content;
mod content_media;
mod imports;
mod jobs;
mod libraries;
mod mcp;
mod preview_jobs;
mod project_store;
mod retiming;
mod runtime;
mod session;
mod speech;
mod state;
mod stickers;
mod template_bundle;
mod templates;
mod updates;
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(runtime::setup)
        .invoke_handler(tauri::generate_handler![
            mcp::commands::mcp_start,
            mcp::commands::mcp_stop,
            mcp::commands::mcp_reply,
            mcp::commands::mcp_progress,
            mcp::commands::mcp_attention,
            mcp::commands::mcp_clients,
            mcp::commands::mcp_change_client,
            updates::check_for_updates,
            updates::download_app_update,
            updates::cancel_app_update,
            updates::install_app_update,
            updates::restart_for_update,
            commands::audio::prepare_audio,
            commands::leveling::measure_loudness,
            speech::title_library,
            speech::edit_title_library,
            speech::start_captions,
            speech::caption_draft,
            speech::discard_captions,
            speech::voices::caption_voices,
            speech::voices::dismiss_caption_voice,
            speech::voices::name_caption_voice,
            speech::apply_captions,
            speech::caption_conflicts,
            speech::teach::teach_caption_voice,
            speech::teach::save_caption_voice,
            speech::export_srt,
            speech::preferences::transcription_settings,
            speech::preferences::set_transcription_settings,
            speech::preferences::download_speech_model,
            speech::preferences::delete_speech_model,
            speech::preferences::set_speech_key,
            speech::preferences::remove_speech_key,
            speech::preferences::test_speech_key,
            commands::content::content_pack_status,
            commands::content::set_content_pack_root,
            commands::content::content_manifest,
            commands::content::content_fonts,
            commands::content::content_blob,
            commands::content::content_blobs,
            commands::content::content_cover,
            commands::content::content_motions,
            commands::content::add_content_media,
            commands::editing::startup,
            commands::editing::editor_snapshot,
            commands::editing::edit,
            commands::editing::retime_clip,
            commands::editing::history,
            commands::editing::clipboard,
            commands::projects::new_project,
            commands::projects::open_project,
            commands::projects::recover_project,
            commands::projects::save,
            commands::projects::autosave,
            commands::projects::discard_recovery,
            commands::lifecycle::close_editor,
            commands::lifecycle::cancel_job,
            commands::media::import_media,
            commands::media::prepare_preview,
            commands::media::prepare_compatible_preview,
            commands::media::prepare_media_artwork,
            commands::media::relink_media,
            commands::media::sticker_library,
            commands::media::import_sticker,
            commands::media::template_library,
            commands::media::prepare_template,
            commands::media::import_media_now,
            commands::render::export_target_exists,
            commands::render::start_export,
            commands::render::preview_footage_blur,
            commands::render::render_plan,
            commands::render::preview_title,
            commands::media::preview_template,
            commands::render::preview_title_frame,
            commands::render::preview_shape_mask,
            commands::render::title_motion_strip,
            commands::render::preview_preset,
            commands::render::clip_lut,
            commands::render::analyze_transition_frame,
            assistant::assistant_settings,
            assistant::set_assistant_settings,
            assistant::set_assistant_key,
            assistant::remove_assistant_key,
            assistant::assistant_models,
            assistant::test_assistant,
            assistant::assistant_send,
            assistant::assistant_cancel,
            commands::assistant::assistant_reference,
            commands::assistant::assistant_edits,
            commands::assistant::edit_properties_patch,
            commands::agent_draft::agent_draft_begin,
            commands::agent_draft::agent_draft_snapshot,
            commands::agent_draft::agent_draft_status,
            commands::agent_draft::agent_draft_review,
            commands::agent_draft::agent_draft_accept,
            commands::agent_draft::agent_draft_discard
        ])
        .run(tauri::generate_context!())
        .expect("Shrapwill could not start");
}
