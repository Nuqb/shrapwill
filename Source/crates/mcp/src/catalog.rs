//! The tools, instructions and manual Shrapwill wrote for outside AI apps.
use rmcp::model::{Resource, Tool};
use serde::Deserialize;
use shrapwill_mcp_bridge::CATALOG_FILE;
use std::path::Path;

/// The catalog versions this program understands.
pub const VERSION: u32 = 1;

/// Shown to the AI app when Shrapwill has not turned the connection on.
pub const SETUP: &str = "Shrapwill is not set up for other AI apps yet. Ask the user to open Shrapwill, go to Settings > AI agent and turn on \"Other AI apps\". Then this connection lists Shrapwill's tools (the AI app may need a restart).";

#[derive(Deserialize)]
pub struct ManualTopic {
    #[serde(flatten)]
    pub resource: Resource,
    pub text: String,
}

#[derive(Deserialize)]
pub struct Catalog {
    pub version: u32,
    pub instructions: String,
    pub tools: Vec<Tool>,
    pub resources: Vec<ManualTopic>,
}

/// Reads the catalog; `None` when the feature is off or the file is from a newer version.
pub fn read(data: &Path) -> Option<Catalog> {
    let bytes = std::fs::read(data.join(CATALOG_FILE)).ok()?;
    let catalog: Catalog = serde_json::from_slice(&bytes).ok()?;
    (catalog.version == VERSION).then_some(catalog)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) const SAMPLE: &str = r#"{
      "version": 1,
      "instructions": "Use get_project_overview first.",
      "tools": [{
        "name": "get_clip", "title": "Get clip",
        "description": "Returns one clip in full.",
        "inputSchema": {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"], "additionalProperties": false},
        "annotations": {"title": "Get clip", "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false}
      }],
      "resources": [{"uri": "shrapwill://manual/concepts", "name": "concepts", "title": "Concepts", "mimeType": "text/markdown", "text": "Frames and tracks."}]
    }"#;

    #[test]
    fn reads_the_catalog_the_app_writes() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(CATALOG_FILE), SAMPLE).unwrap();
        let catalog = read(dir.path()).unwrap();
        assert_eq!(catalog.tools[0].name, "get_clip");
        assert_eq!(
            catalog.tools[0]
                .annotations
                .as_ref()
                .unwrap()
                .read_only_hint,
            Some(true)
        );
        assert_eq!(
            catalog.resources[0].resource.uri,
            "shrapwill://manual/concepts"
        );
    }

    #[test]
    fn a_missing_or_newer_catalog_is_ignored() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read(dir.path()).is_none());
        std::fs::write(
            dir.path().join(CATALOG_FILE),
            SAMPLE.replace("\"version\": 1", "\"version\": 9"),
        )
        .unwrap();
        assert!(read(dir.path()).is_none());
    }
}
