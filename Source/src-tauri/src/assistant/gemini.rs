//! Google Gemini `streamGenerateContent` with function calling.
//!
//! The key travels in the `x-goog-api-key` header, never in the address. Model
//! turns are replayed exactly as received so their thought signatures stay valid.
//! Tool schemas are reduced to the subset Gemini accepts; free-form objects are
//! described as JSON text, which the interface parses back.
use super::{
    client::Call,
    sse::Event,
    wire::{Message, Part, RawTurn, Reply, StreamEvent, ToolSpec, Usage},
};
use serde_json::{json, Map, Value};

const PROVIDER: &str = "gemini";

pub(crate) fn send(call: &Call) -> Result<Reply, String> {
    let body = body(call);
    let request = call
        .agent
        .post(format!(
            "{}/models/{}:streamGenerateContent?alt=sse",
            call.endpoint,
            model_path(&call.model)
        ))
        .header("x-goog-api-key", call.key.as_deref().unwrap_or_default());
    let mut stream = Stream::default();
    call.stream(request, &body, |event| stream.event(&event, call.emit))?;
    Ok(stream.finish(&call.model))
}

pub(crate) fn models(call: &Call) -> Result<Vec<String>, String> {
    let list = call.get_json(
        call.agent
            .get(format!("{}/models?pageSize=200", call.endpoint))
            .header("x-goog-api-key", call.key.as_deref().unwrap_or_default()),
    )?;
    Ok(list["models"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|model| {
            model["supportedGenerationMethods"]
                .as_array()
                .is_some_and(|methods| methods.iter().any(|m| m == "generateContent"))
        })
        .filter_map(|model| model["name"].as_str())
        .map(|name| name.trim_start_matches("models/").to_string())
        .collect())
}

/// Model names contain only letters, digits, dots and dashes.
fn model_path(model: &str) -> String {
    model
        .trim_start_matches("models/")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect()
}

pub(crate) fn body(call: &Call) -> Value {
    let request = call.request;
    let contents: Vec<Value> = request
        .messages
        .iter()
        .map(|message| message_json(message, &call.model))
        .collect();
    let mut body = json!({
        "systemInstruction": {"parts": [{"text": request.system}]},
        "contents": contents,
    });
    if !request.tools.is_empty() {
        let declarations: Vec<Value> = request.tools.iter().map(tool_json).collect();
        body["tools"] = json!([{"functionDeclarations": declarations}]);
    }
    body
}

fn tool_json(tool: &ToolSpec) -> Value {
    let mut declaration = json!({"name": tool.name, "description": tool.description});
    let parameters = schema(&tool.schema);
    if parameters["properties"]
        .as_object()
        .is_some_and(|p| !p.is_empty())
    {
        declaration["parameters"] = parameters;
    }
    declaration
}

/// Keeps the schema keywords Gemini accepts. Objects without listed properties
/// become strings holding JSON.
pub(crate) fn schema(source: &Value) -> Value {
    let mut out = Map::new();
    let kind = match &source["type"] {
        Value::Array(kinds) => {
            if kinds.iter().any(|k| k == "null") {
                out.insert("nullable".into(), true.into());
            }
            kinds
                .iter()
                .find(|k| *k != "null")
                .cloned()
                .unwrap_or("string".into())
        }
        Value::Null => "string".into(),
        kind => kind.clone(),
    };
    let free_object = kind == "object"
        && source["properties"]
            .as_object()
            .is_none_or(|properties| properties.is_empty());
    let description = source["description"].as_str().unwrap_or_default();
    if free_object {
        out.insert("type".into(), "string".into());
        let note = "A JSON object written as text.";
        out.insert(
            "description".into(),
            format!("{description} {note}").trim().into(),
        );
        return Value::Object(out);
    }
    out.insert("type".into(), kind.clone());
    if !description.is_empty() {
        out.insert("description".into(), description.into());
    }
    for key in [
        "enum", "required", "minimum", "maximum", "minItems", "maxItems", "format",
    ] {
        if let Some(value) = source.get(key) {
            out.insert(key.into(), value.clone());
        }
    }
    if let Some(properties) = source["properties"].as_object() {
        let converted: Map<String, Value> = properties
            .iter()
            .map(|(name, property)| (name.clone(), schema(property)))
            .collect();
        out.insert("properties".into(), Value::Object(converted));
    }
    if let Some(items) = source.get("items") {
        out.insert("items".into(), schema(items));
    }
    Value::Object(out)
}

fn message_json(message: &Message, model: &str) -> Value {
    if message.role == "assistant" {
        if let Some(raw) = message.raw_for(PROVIDER, model) {
            return json!({"role": "model", "parts": raw});
        }
    }
    let mut parts = vec![];
    let mut pictures = vec![];
    for part in &message.parts {
        match part {
            Part::Text { text } if !text.is_empty() => parts.push(json!({"text": text})),
            Part::Text { .. } => {}
            Part::Image { data } => pictures.push(data.clone()),
            Part::ToolCall { name, input, .. } => {
                parts.push(json!({"functionCall": {"name": name, "args": input}}))
            }
            Part::ToolResult {
                name,
                content,
                images,
                is_error,
                ..
            } => {
                let key = if *is_error { "error" } else { "result" };
                parts.push(json!({"functionResponse": {"name": name, "response": {key: content}}}));
                pictures.extend(images.iter().cloned());
            }
        }
    }
    parts.extend(
        pictures
            .iter()
            .map(|data| json!({"inlineData": {"mimeType": "image/jpeg", "data": data}})),
    );
    if parts.is_empty() {
        parts.push(json!({"text": "(empty)"}));
    }
    let role = if message.role == "assistant" {
        "model"
    } else {
        "user"
    };
    json!({"role": role, "parts": parts})
}

#[derive(Default)]
pub(crate) struct Stream {
    raw: Vec<Value>,
    finish: String,
    blocked: Option<String>,
    usage: Usage,
}

impl Stream {
    pub(crate) fn event(
        &mut self,
        event: &Event,
        emit: &dyn Fn(StreamEvent),
    ) -> Result<(), String> {
        let data: Value = serde_json::from_str(&event.data)
            .map_err(|_| "Gemini sent an unreadable response.".to_string())?;
        if let Some(message) = data["error"]["message"].as_str() {
            return Err(format!("Gemini stopped the reply: {message}"));
        }
        if let Some(reason) = data["promptFeedback"]["blockReason"].as_str() {
            self.blocked = Some(format!("Gemini declined the request ({reason})."));
        }
        let usage = &data["usageMetadata"];
        if usage.is_object() {
            self.usage.input_tokens = usage["promptTokenCount"].as_u64().unwrap_or(0);
            self.usage.output_tokens = usage["candidatesTokenCount"].as_u64().unwrap_or(0);
            self.usage.cached_tokens = usage["cachedContentTokenCount"].as_u64().unwrap_or(0);
        }
        let candidate = &data["candidates"][0];
        for part in candidate["content"]["parts"]
            .as_array()
            .into_iter()
            .flatten()
        {
            self.add(part.clone(), emit);
        }
        if let Some(reason) = candidate["finishReason"].as_str() {
            self.finish = reason.into();
        }
        Ok(())
    }

    /// Appends a streamed part, joining plain text pieces into one part.
    fn add(&mut self, part: Value, emit: &dyn Fn(StreamEvent)) {
        let plain = |p: &Value| {
            p.as_object()
                .is_some_and(|o| o.len() == 1 && o.contains_key("text"))
        };
        if let Some(name) = part["functionCall"]["name"].as_str() {
            emit(StreamEvent::ToolStarted { name: name.into() });
        } else if part["thought"] != true {
            if let Some(text) = part["text"].as_str() {
                emit(StreamEvent::Text { text: text.into() });
            }
        }
        if plain(&part) {
            if let Some(last) = self.raw.last_mut().filter(|last| plain(last)) {
                let joined = format!(
                    "{}{}",
                    last["text"].as_str().unwrap_or_default(),
                    part["text"].as_str().unwrap_or_default()
                );
                last["text"] = joined.into();
                return;
            }
        }
        self.raw.push(part);
    }

    pub(crate) fn finish(self, model: &str) -> Reply {
        let mut parts = vec![];
        for (index, part) in self.raw.iter().enumerate() {
            if let Some(call) = part.get("functionCall") {
                parts.push(Part::ToolCall {
                    id: call["id"]
                        .as_str()
                        .map(String::from)
                        .unwrap_or_else(|| format!("call_{index}")),
                    name: call["name"].as_str().unwrap_or_default().into(),
                    input: call.get("args").cloned().unwrap_or(json!({})),
                    invalid: None,
                });
            } else if let (Some(text), false) = (part["text"].as_str(), part["thought"] == true) {
                parts.push(Part::Text { text: text.into() });
            }
        }
        let has_calls = parts.iter().any(|p| matches!(p, Part::ToolCall { .. }));
        let refused = self.blocked.is_some()
            || matches!(
                self.finish.as_str(),
                "SAFETY" | "PROHIBITED_CONTENT" | "BLOCKLIST" | "SPII" | "RECITATION"
            );
        let stop = if refused {
            "refusal"
        } else if has_calls {
            "tools"
        } else if self.finish == "MAX_TOKENS" {
            "length"
        } else {
            "end"
        };
        Reply {
            message: Message {
                role: "assistant".into(),
                parts,
                raw: Some(RawTurn {
                    provider: PROVIDER.into(),
                    model: model.into(),
                    content: Value::Array(self.raw),
                }),
            },
            stop: stop.into(),
            notice: self.blocked,
            usage: self.usage,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_joined_and_signed_calls_are_kept_for_replay() {
        let mut stream = Stream::default();
        for data in [
            r#"{"candidates":[{"content":{"role":"model","parts":[{"text":"Cutting "}]}}]}"#,
            r#"{"candidates":[{"content":{"role":"model","parts":[{"text":"now."}]}}]}"#,
            r#"{"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"apply_edits","args":{"edits":[]}},"thoughtSignature":"abc"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":4}}"#,
        ] {
            let event = Event {
                name: String::new(),
                data: data.into(),
            };
            stream.event(&event, &|_| {}).unwrap();
        }
        let reply = stream.finish("gemini-x");
        assert_eq!(reply.stop, "tools");
        assert_eq!(reply.message.text(), "Cutting now.");
        let raw = &reply.message.raw.as_ref().unwrap().content;
        assert_eq!(raw.as_array().unwrap().len(), 2);
        assert_eq!(raw[1]["thoughtSignature"], "abc");
    }

    #[test]
    fn schemas_drop_unsupported_keywords_and_free_objects() {
        let converted = schema(&json!({
            "type": "object",
            "additionalProperties": false,
            "properties": {
                "patch": {"type": "object", "description": "Changes."},
                "frame": {"type": ["integer", "null"]},
                "edits": {"type": "array", "items": {"type": "object"}}
            },
            "required": ["patch"]
        }));
        assert!(converted.get("additionalProperties").is_none());
        assert_eq!(converted["properties"]["patch"]["type"], "string");
        assert_eq!(converted["properties"]["frame"]["nullable"], true);
        assert_eq!(converted["properties"]["edits"]["items"]["type"], "string");
    }

    #[test]
    fn model_names_cannot_change_the_address() {
        assert_eq!(model_path("models/gemini-x.1"), "gemini-x.1");
        assert_eq!(model_path("../evil?key=1"), "..evilkey1");
    }
}
