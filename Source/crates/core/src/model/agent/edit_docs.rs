//! One documentation entry per `Edit` variant, written for the AI assistant.
//!
//! Timeline positions (`start`, `frame`, `delta`, `frames`) are whole project
//! frames; convert seconds with the project frame rate. Every edit is checked by
//! the core and either applies completely or not at all, with an error message.
use crate::Edit;

/// One documented field of an edit.
#[derive(Debug, Clone, Copy, serde::Serialize)]
pub struct FieldDoc {
    pub name: &'static str,
    /// Short type description, such as `string`, `integer frame` or `boolean`.
    pub kind: &'static str,
    pub doc: &'static str,
}

/// Documentation for one `Edit` variant.
#[derive(Debug, Clone, Copy, serde::Serialize)]
pub struct EditDoc {
    /// The serialized `type` tag.
    pub name: &'static str,
    pub summary: &'static str,
    pub fields: &'static [FieldDoc],
    /// A complete JSON example; absent for edits that need prepared assets.
    pub example: Option<&'static str>,
    /// For edits that need media or assets prepared first: the assistant tool
    /// that prepares them and applies this edit.
    pub tool: Option<&'static str>,
}

const fn field(name: &'static str, kind: &'static str, doc: &'static str) -> FieldDoc {
    FieldDoc { name, kind, doc }
}

const CLIP_ID: FieldDoc = field("id", "string", "Clip id from the project overview.");
const CLIP_IDS: FieldDoc = field(
    "ids",
    "string[]",
    "Clip ids. Linked audio/video partners are included automatically.",
);
const TRACK_ID: FieldDoc = field("track_id", "string", "Destination track id.");
const START: FieldDoc = field(
    "start",
    "integer frame",
    "Timeline frame where the clip begins.",
);
const RIPPLE: FieldDoc = field(
    "ripple",
    "boolean",
    "true closes the resulting gap by moving later clips on the same tracks.",
);
const ENABLED: FieldDoc = field("enabled", "boolean", "Turns the mode on or off.");

macro_rules! doc {
    ($name:literal, $summary:literal, [$($field:expr),* $(,)?], $example:literal) => {
        EditDoc { name: $name, summary: $summary, fields: &[$($field),*], example: Some($example), tool: None }
    };
    ($name:literal, $summary:literal, [$($field:expr),* $(,)?], tool = $tool:literal) => {
        EditDoc { name: $name, summary: $summary, fields: &[$($field),*], example: None, tool: Some($tool) }
    };
}

pub const EDIT_DOCS: &[EditDoc] = &[
    doc!("project_settings", "Changes the canvas size and frame rate. Clip timing is converted to the new rate.",
        [field("width", "integer", "Canvas width in pixels (even, 64 to 7680)."),
         field("height", "integer", "Canvas height in pixels (even, 64 to 7680)."),
         field("fps", "{num, den}", "Frame rate as a fraction, 1 to 120 fps, e.g. {num: 30000, den: 1001} for 29.97.")],
        r##"{"type":"project_settings","width":1080,"height":1920,"fps":{"num":30,"den":1}}"##),
    doc!("retime", "Replaces a clip's source with a speed-changed render. Use the retime_clip tool, which renders the media first.",
        [CLIP_ID], tool = "retime_clip"),
    doc!("set_auto_ripple", "Auto Ripple: insertions, trims and deletions move following unlocked content.",
        [ENABLED], r##"{"type":"set_auto_ripple","enabled":true}"##),
    doc!("set_connected_clips", "Connected clips: clips on other tracks follow the main-track clip under them.",
        [ENABLED], r##"{"type":"set_connected_clips","enabled":false}"##),
    doc!("set_magnetic_timeline", "Magnetic timeline: keeps the main video track gapless.",
        [ENABLED], r##"{"type":"set_magnetic_timeline","enabled":true}"##),
    doc!("rename", "Renames the project.",
        [field("name", "string", "New project name.")],
        r##"{"type":"rename","name":"Holiday cut"}"##),
    doc!("add_track", "Adds an empty track.",
        [field("kind", "\"video\" | \"audio\" | \"text\"", "Track type. Text tracks hold titles and captions.")],
        r##"{"type":"add_track","kind":"audio"}"##),
    doc!("set_text_default", "Sets the title style that new titles and captions on a text track start with.",
        [field("id", "string", "Text track id."),
         field("preset", "StaticTitle", "Copy textDefault from get_project_overview with trackId and change the requested fields."),
         field("apply_existing", "boolean?", "Also apply changed styling to existing static titles and captions on this track. Defaults to false. Preserves wording, speaker and timing.")],
        r##"{"type":"set_text_default","id":"track-1","preset":{"title":{"text":"Example text","style":"quick-text","fontSize":64,"color":"#ffffff"},"seconds":5,"x":0,"y":0}}"##),
    doc!("delete_tracks", "Deletes tracks and everything on them.",
        [field("ids", "string[]", "Track ids. Locked tracks cannot be deleted.")],
        r##"{"type":"delete_tracks","ids":["track-3"]}"##),
    doc!("set_track", "Renames, locks, mutes or hides a track. Omitted fields stay unchanged.",
        [field("id", "string", "Track id."),
         field("name", "string?", "New track name."),
         field("locked", "boolean?", "Locked tracks reject every edit to their clips."),
         field("muted", "boolean?", "Mutes the track's audio in preview and export."),
         field("visible", "boolean?", "Hides the track's picture in preview and export.")],
        r##"{"type":"set_track","id":"track-2","muted":true}"##),
    doc!("add_clip", "Places imported media on a track. Video with sound adds a linked audio clip on an audio track.",
        [field("media_id", "string", "Media id from the overview (import files first with import_media)."),
         TRACK_ID, START],
        r##"{"type":"add_clip","media_id":"media-1","track_id":"track-1","start":0}"##),
    doc!("add_title", "Adds a library title design. An empty track_id creates or reuses a text track.",
        [TRACK_ID, START,
         field("style", "string", "Title design id from search_catalog kind \"titles\" (e.g. \"quick-text\").")],
        r##"{"type":"add_title","track_id":"","start":30,"style":"quick-text"}"##),
    doc!("add_custom_title", "Adds a title with explicit text and formatting.",
        [TRACK_ID, START,
         field("preset", "StaticTitle", "{title: {text, style, fontSize 8-250, color #rrggbb, format?}, seconds, x, y}.")],
        r##"{"type":"add_custom_title","track_id":"","start":0,"preset":{"title":{"text":"Chapter one","style":"quick-text","fontSize":72,"color":"#ffcc00"},"seconds":4,"x":0,"y":-300}}"##),
    doc!("add_captions", "Adds timed captions. Omit a cue's style to use plain white captions.",
        [field("track_id", "string?", "Caption track id; omit to create one."),
         field("by_speaker", "boolean?", "Put each speaker's captions on the unlocked text track named after them, in its text default, creating missing tracks. Not with track_id."),
         field("existing", "string?", "Where a cue overlaps a clip already on its track: \"replace\" removes the captions there, \"keep\" leaves the cue out. Omitted, nothing is added."),
         field("speaker_tracks", "object?", "With by_speaker, the text track for a speaker: {speaker id: track id}. Speakers left out go to the track with their name."),
         field("cues", "CaptionCue[]", "{start, end (frames), speaker {id, name}, text, style?}.")],
        r##"{"type":"add_captions","cues":[{"start":0,"end":45,"speaker":{"id":"speaker-1","name":"Speaker 1"},"text":"Welcome back!"}]}"##),
    doc!("replace_media", "Swaps one clip's media for another, keeping its timing and placement.",
        [CLIP_ID, field("media_id", "string", "Replacement media id.")],
        r##"{"type":"replace_media","id":"clip-1","media_id":"media-2"}"##),
    doc!("insert_template", "Inserts a split-screen layout template. Use the insert_template tool.",
        [START], tool = "insert_template"),
    doc!("add_sticker", "Places transparent sticker media. Use the add_sticker tool to import a library sticker first.",
        [field("media_id", "string", "Imported sticker media id."),
         field("track_id", "string", "Track id; empty uses a Stickers track."), START],
        r##"{"type":"add_sticker","media_id":"media-5","track_id":"","start":60}"##),
    doc!("add_effect_layer", "Adds an effect layer that applies an effect to everything below it.",
        [field("effect", "string", "The \"layer\" value of a search_catalog filters or video_effects item."),
         field("name", "string", "Display name for the layer."),
         TRACK_ID, START],
        r##"{"type":"add_effect_layer","effect":"glitch_1","name":"Glitch","track_id":"track-1","start":0}"##),
    doc!("add_template_title", "Adds a layered animated title from the content pack. Use the add_title tool with a \"pack:\" title id.",
        [TRACK_ID, START], tool = "add_title"),
    doc!("move", "Moves clips in time and optionally to another track of the same kind. Titles may move between video and text tracks; static titles moved onto a text track take its text default.",
        [CLIP_IDS,
         field("delta", "integer frames", "Frames to move; negative moves earlier."),
         field("target_track", "string?", "Destination track id, or null to stay on the same tracks.")],
        r##"{"type":"move","ids":["clip-1"],"delta":30,"target_track":null}"##),
    doc!("trim", "Moves one edge of a clip to a timeline frame. Limited by the available source media.",
        [CLIP_ID,
         field("edge", "\"left\" | \"right\"", "Which edge to move."),
         field("frame", "integer frame", "New timeline frame of that edge.")],
        r##"{"type":"trim","id":"clip-1","edge":"right","frame":240}"##),
    doc!("split", "Cuts clips at a timeline frame into two clips.",
        [CLIP_IDS, field("frame", "integer frame", "Cut position; must be inside each clip.")],
        r##"{"type":"split","ids":["clip-1"],"frame":120}"##),
    doc!("trim_to_playhead", "Removes the part of each clip before (left) or after (right) a frame.",
        [CLIP_IDS,
         field("edge", "\"left\" | \"right\"", "left removes the part before the frame, right the part after it."),
         field("frame", "integer frame", "Cut position."), RIPPLE],
        r##"{"type":"trim_to_playhead","ids":["clip-1"],"edge":"left","frame":90,"ripple":true}"##),
    doc!("delete", "Deletes clips and their linked partners.", [CLIP_IDS, RIPPLE],
        r##"{"type":"delete","ids":["clip-2"],"ripple":true}"##),
    doc!("properties", "Replaces all of a clip's properties. Prefer update_clip_properties, which changes only the fields you name.",
        [CLIP_ID, field("props", "Properties", "Complete properties object; see describe_properties.")],
        r##"{"type":"properties","id":"clip-1","props":{"opacity":0.5}}"##),
    doc!("style_caption_track", "Copies one caption's style to every caption on its track.",
        [field("id", "string", "Caption clip id whose style is copied.")],
        r##"{"type":"style_caption_track","id":"clip-7"}"##),
    doc!("apply_title_style", "Copies one static title's or caption's look (style, colour, size and formatting) to every title of the same kind: captions to captions, plain titles to plain titles. Animated template titles are skipped.",
        [field("id", "string", "Title or caption clip id whose look is copied."),
         field("scope", "\"track\" | \"project\"", "track (default): its own track. project: every unlocked track.")],
        r##"{"type":"apply_title_style","id":"clip-7","scope":"project"}"##),
    doc!("set_caption_speaker", "Relabels every caption of one speaker on a caption track, optionally restyling them. An empty track_id relabels that speaker on every unlocked caption track.",
        [TRACK_ID,
         field("from", "string", "Current speaker id."),
         field("speaker", "{id, name}", "New speaker label."),
         field("style", "StaticTitle?", "Optional style for that speaker's captions.")],
        r##"{"type":"set_caption_speaker","track_id":"track-4","from":"speaker-1","speaker":{"id":"speaker-1","name":"Alex"}}"##),
    doc!("level_clips_audio", "Adds volume changes keyframed on top of each clip's volume and turns Auto normalize off. Use the level_audio tool to measure and level automatically.",
        [field("levels", "{id, keys: [seconds from clip start, dB change -30..12][]}[]", "Per-clip changes in increasing time order.")],
        r##"{"type":"level_clips_audio","levels":[{"id":"clip-1","keys":[[0.0,0.0],[2.0,-6.0]]}]}"##),
    doc!("set_title", "Replaces a title clip's text and formatting. Read the current title with get_clip first. Changing a caption's speaker moves it to the free text track named after that speaker, in that track's text default.",
        [CLIP_ID, field("title", "Title", "{text, style, fontSize 8-250, color #rrggbb, format?, template?, caption?}.")],
        r##"{"type":"set_title","id":"clip-3","title":{"text":"New text","style":"quick-text","fontSize":64,"color":"#ffffff"}}"##),
    doc!("align_title", "Places a title's text at one of nine frame positions and clears the clip's position offset, as the Alignment grid does.",
        [CLIP_ID, field("align", "string", "\"left\", \"center\" or \"right\"."),
         field("vertical_anchor", "string", "\"top\", \"middle\" or \"bottom\".")],
        r##"{"type":"align_title","id":"clip-3","align":"center","vertical_anchor":"middle"}"##),
    doc!("set_title_slot", "Changes the text of one editable slot of a layered title.",
        [CLIP_ID, field("slot", "string", "Slot id from get_clip."), field("text", "string", "New text.")],
        r##"{"type":"set_title_slot","id":"clip-3","slot":"text-1","text":"Subscribe"}"##),
    doc!("set_transition", "Sets the transition into a video clip from the clip before it; kind \"none\" removes it.",
        [CLIP_ID,
         field("kind", "string", "Transition id from search_catalog kind \"transitions\", or \"none\"."),
         field("frames", "integer frames", "Length; shortened automatically when the clips are too short.")],
        r##"{"type":"set_transition","id":"clip-2","kind":"dissolve","frames":30}"##),
    doc!("detach_audio", "Unlinks a video clip's audio so both can be edited separately.",
        [CLIP_ID], r##"{"type":"detach_audio","id":"clip-1"}"##),
    doc!("relink", "Points missing media at a file again. Use the relink_media tool, which probes the file.",
        [field("media_id", "string", "Missing media id.")], tool = "relink_media"),
];

/// The documentation entry for an edit. Matching every variant keeps the
/// assistant reference complete: a new variant fails to compile until listed.
pub fn edit_doc(edit: &Edit) -> &'static EditDoc {
    let name = match edit {
        Edit::ProjectSettings { .. } => "project_settings",
        Edit::Retime { .. } => "retime",
        Edit::SetAutoRipple { .. } => "set_auto_ripple",
        Edit::SetConnectedClips { .. } => "set_connected_clips",
        Edit::SetMagneticTimeline { .. } => "set_magnetic_timeline",
        Edit::Rename { .. } => "rename",
        Edit::AddTrack { .. } => "add_track",
        Edit::SetTextDefault { .. } => "set_text_default",
        Edit::DeleteTracks { .. } => "delete_tracks",
        Edit::SetTrack { .. } => "set_track",
        Edit::AddClip { .. } => "add_clip",
        Edit::AddTitle { .. } => "add_title",
        Edit::AddCustomTitle { .. } => "add_custom_title",
        Edit::AddCaptions { .. } => "add_captions",
        Edit::ReplaceMedia { .. } => "replace_media",
        Edit::InsertTemplate { .. } => "insert_template",
        Edit::AddSticker { .. } => "add_sticker",
        Edit::AddEffectLayer { .. } => "add_effect_layer",
        Edit::AddTemplateTitle { .. } => "add_template_title",
        Edit::Move { .. } => "move",
        Edit::Trim { .. } => "trim",
        Edit::Split { .. } => "split",
        Edit::TrimToPlayhead { .. } => "trim_to_playhead",
        Edit::Delete { .. } => "delete",
        Edit::Properties { .. } => "properties",
        Edit::StyleCaptionTrack { .. } => "style_caption_track",
        Edit::ApplyTitleStyle { .. } => "apply_title_style",
        Edit::SetCaptionSpeaker { .. } => "set_caption_speaker",
        Edit::LevelClipsAudio { .. } => "level_clips_audio",
        Edit::SetTitle { .. } => "set_title",
        Edit::AlignTitle { .. } => "align_title",
        Edit::SetTitleSlot { .. } => "set_title_slot",
        Edit::SetTransition { .. } => "set_transition",
        Edit::DetachAudio { .. } => "detach_audio",
        Edit::Relink { .. } => "relink",
    };
    EDIT_DOCS
        .iter()
        .find(|doc| doc.name == name)
        .expect("every edit variant has a documentation entry")
}
