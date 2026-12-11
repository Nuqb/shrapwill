//! Provider-neutral conversation types exchanged with the interface.
//!
//! The interface keeps the conversation and sends it whole with each request.
//! Each assistant turn also carries the provider's own content (`raw`), which is
//! replayed unchanged to the provider that wrote it, so reasoning blocks and
//! signatures stay valid.
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Message {
    /// `user` or `assistant`.
    pub role: String,
    pub parts: Vec<Part>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raw: Option<RawTurn>,
}

/// A provider's own form of an assistant turn.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RawTurn {
    pub provider: String,
    pub model: String,
    pub content: Value,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum Part {
    Text {
        text: String,
    },
    /// A JPEG picture, base64 encoded, such as a preview frame.
    Image {
        data: String,
    },
    #[serde(rename_all = "camelCase")]
    ToolCall {
        id: String,
        name: String,
        input: Value,
        /// Set when the model's arguments were not valid JSON.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        invalid: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    ToolResult {
        id: String,
        name: String,
        content: String,
        #[serde(default)]
        images: Vec<String>,
        #[serde(default)]
        is_error: bool,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ToolSpec {
    pub name: String,
    pub description: String,
    /// JSON Schema of the input object.
    pub schema: Value,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SendRequest {
    /// Identifies the request for cancellation.
    pub id: String,
    /// Stable instructions; changing them between requests defeats caching.
    pub system: String,
    pub messages: Vec<Message>,
    pub tools: Vec<ToolSpec>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Usage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cached_tokens: u64,
}

/// The finished assistant turn.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Reply {
    pub message: Message,
    /// `end`, `tools`, `length`, `refusal` or `paused`.
    pub stop: String,
    /// The provider's explanation when it declined the request.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
    pub usage: Usage,
}

/// Progress sent to the interface while a reply streams.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum StreamEvent {
    Text { text: String },
    ToolStarted { name: String },
}

impl Message {
    /// The interface's parts in order, without provider content.
    pub(crate) fn text(&self) -> String {
        self.parts
            .iter()
            .filter_map(|part| match part {
                Part::Text { text } => Some(text.as_str()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("")
    }

    /// The raw content when this turn came from `provider` and `model`.
    pub(crate) fn raw_for(&self, provider: &str, model: &str) -> Option<&Value> {
        self.raw
            .as_ref()
            .filter(|raw| raw.provider == provider && raw.model == model)
            .map(|raw| &raw.content)
    }
}

/// Parses streamed tool arguments, keeping the error when they are incomplete.
pub(crate) fn tool_call(id: String, name: String, arguments: &str) -> Part {
    let text = if arguments.trim().is_empty() {
        "{}"
    } else {
        arguments
    };
    match serde_json::from_str::<Value>(text) {
        Ok(input) if input.is_object() => Part::ToolCall {
            id,
            name,
            input,
            invalid: None,
        },
        _ => Part::ToolCall {
            id,
            name,
            input: Value::Object(Default::default()),
            invalid: Some("The tool arguments were not a complete JSON object.".into()),
        },
    }
}
