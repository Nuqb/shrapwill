use cutline_core::{media::Cancel, Editor};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{atomic::AtomicBool, Condvar, Mutex},
};

#[derive(Default)]
pub(crate) struct Session {
    pub(crate) editor: Editor,
    pub(crate) path: Option<String>,
    pub(crate) updates: cutline_core::sync::PublishedState,
    /// The AI agent's working copy, merged into `editor` when the user accepts it.
    pub(crate) draft: Option<Draft>,
}
/// A copy of the project an AI agent edits while the user keeps editing theirs.
pub(crate) struct Draft {
    /// The user's project when the draft started or was last rebased.
    pub(crate) base: cutline_core::Project,
    pub(crate) editor: Editor,
    pub(crate) updates: cutline_core::sync::PublishedState,
    /// Who is working on it: the built-in agent or an outside AI app's name.
    pub(crate) client: String,
}
/// Which copy of the project a command acts on.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Workspace {
    #[default]
    Main,
    Draft,
}
const NO_DRAFT: &str =
    "The AI agent's changes were accepted or discarded. Start again from the user's project.";
impl Session {
    pub(crate) fn editor_in(&self, ws: Workspace) -> Result<&Editor, String> {
        match ws {
            Workspace::Main => Ok(&self.editor),
            Workspace::Draft => self
                .draft
                .as_ref()
                .map(|d| &d.editor)
                .ok_or_else(|| NO_DRAFT.into()),
        }
    }
    pub(crate) fn editor_mut(&mut self, ws: Workspace) -> Result<&mut Editor, String> {
        match ws {
            Workspace::Main => Ok(&mut self.editor),
            Workspace::Draft => self
                .draft
                .as_mut()
                .map(|d| &mut d.editor)
                .ok_or_else(|| NO_DRAFT.into()),
        }
    }
    pub(crate) fn session_id(&self, ws: Workspace) -> Result<&str, String> {
        match ws {
            Workspace::Main => Ok(&self.updates.session_id),
            Workspace::Draft => self
                .draft
                .as_ref()
                .map(|d| d.updates.session_id.as_str())
                .ok_or_else(|| NO_DRAFT.into()),
        }
    }
    /// Every project in the session: the user's, and the draft and its base.
    pub(crate) fn projects_mut(&mut self) -> impl Iterator<Item = &mut cutline_core::Project> {
        let draft = self
            .draft
            .as_mut()
            .map(|d| [&mut d.editor.project, &mut d.base]);
        std::iter::once(&mut self.editor.project).chain(draft.into_iter().flatten())
    }
}
pub(crate) struct AppState {
    pub(crate) title_samples: Mutex<std::collections::VecDeque<cutline_core::render::RenderPlan>>,
    pub(crate) captions: Mutex<crate::speech::DraftSlot>,
    pub(crate) updates: std::sync::Arc<crate::updates::UpdateState>,
    pub(crate) session: Mutex<Session>,
    pub(crate) jobs: Mutex<HashMap<String, Cancel>>,
    pub(crate) slots: (Mutex<usize>, Condvar),
    pub(crate) import_slots: (Mutex<usize>, Condvar),
    pub(crate) preparing_imports: Mutex<std::collections::HashSet<crate::imports::ImportKey>>,
    /// Paths already added to the webview's asset scope, which never revokes them.
    pub(crate) allowed_files: Mutex<std::collections::HashSet<String>>,
    pub(crate) cache: PathBuf,
    pub(crate) data: PathBuf,
    pub(crate) ffmpeg: PathBuf,
    pub(crate) ffprobe: PathBuf,
    pub(crate) encoders: Mutex<Vec<String>>,
    pub(crate) closing: AtomicBool,
}
pub(crate) use cutline_core::sync::Snapshot;
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct JobEvent {
    pub(crate) id: String,
    pub(crate) kind: String,
    pub(crate) label: String,
    pub(crate) progress: f64,
    pub(crate) status: String,
    pub(crate) message: Option<String>,
    pub(crate) path: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Recent {
    pub(crate) name: String,
    pub(crate) path: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Startup {
    pub(crate) snapshot: Snapshot,
    pub(crate) recents: Vec<Recent>,
    pub(crate) recovery: bool,
    pub(crate) encoders: Vec<String>,
    pub(crate) version: String,
}
