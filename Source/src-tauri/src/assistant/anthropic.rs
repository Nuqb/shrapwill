//! Anthropic Messages API over HTTPS with streamed replies.
//!
//! The thinking parameter is omitted so current models think adaptively; the
//! effort level controls depth. Assistant turns are replayed exactly as they
//! were received (thinking blocks included), and the stable system prompt and
//! tool list carry a cache breakpoint.
use super::{
    client::Call,
    sse::Event,
    wire::{self, Message, Part, Reply, StreamEvent, ToolSpec, Usage},
};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const PROVIDER: &str = "anthropic";
const VERSION: &str = "2026-10-21";
const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";
/// Models that accept server-side fallbacks after a declined request.
const FALLBACK_MODELS: [&str; 5] = [
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-sonnet-5-5",
];

pub(crate) fn send(call: &Call) -> Result<Reply, String> {
    let body = body(call);
    let mut request = call
        .agent
        .post(format!("{}/messages", call.endpoint))
        .header("anthropic-version", VERSION)
        .header("x-api-key", call.key.as_deref().unwrap_or_default());
    if FALLBACK_MODELS.contains(&call.model.as_str()) {
        request = request.header("anthropic-beta", FALLBACK_BETA);
    }
    let mut stream = Stream::default();
    call.stream(request, &body, |event| stream.event(&event, call.emit))?;
    Ok(stream.finish(&call.model))
}

pub(crate) fn models(call: &Call) -> Result<Vec<String>, String> {
    let list = call.get_json(
        call.agent
            .get(format!("{}/models?limit=100", call.endpoint))
            .header("anthropic-version", VERSION)
            .header("x-api-key", call.key.as_deref().unwrap_or_default()),
    )?;
    Ok(list["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|model| model["id"].as_str().map(String::from))
        .collect())
}

pub(crate) fn body(call: &Call) -> Value {
    let request = call.request;
    let mut messages: Vec<Value> = request
        .messages
        .iter()
        .map(|message| message_json(message, &call.model))
        .collect();
    mark_last_block(&mut messages);
    let mut body = json!({
        "model": call.model,
        "max_tokens": 64000,
        "stream": true,
        "system": [{"type": "text", "text": request.system, "cache_control": {"type": "ephemeral"}}],
        "tools": request.tools.iter().map(tool_json).collect::<Vec<_>>(),
        "messages": messages,
        "output_config": {"effort": call.effort},
    });
    if FALLBACK_MODELS.contains(&call.model.as_str()) {
        body["fallbacks"] = json!("default");
    }
    body
}

fn tool_json(tool: &ToolSpec) -> Value {
    json!({
        "name": tool.name,
        "description": tool.description,
        "input_schema": tool.schema,
        "eager_input_streaming": true,
    })
}

fn image_json(data: &str) -> Value {
    json!({"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": data}})
}

fn message_json(message: &Message, model: &str) -> Value {
    if message.role == "assistant" {
        if let Some(raw) = message.raw_for(PROVIDER, model) {
            return json!({"role": "assistant", "content": raw});
        }
    }
    // Tool results must come before other content in a user turn.
    let mut results = vec![];
    let mut others = vec![];
    for part in &message.parts {
        match part {
            Part::Text { text } if !text.is_empty() => {
                others.push(json!({"type": "text", "text": text}))
            }
            Part::Text { .. } => {}
            Part::Image { data } => others.push(image_json(data)),
            Part::ToolCall {
                id, name, input, ..
            } => others.push(json!({"type": "tool_use", "id": id, "name": name, "input": input})),
            Part::ToolResult {
                id,
                content,
                images,
                is_error,
                ..
            } => {
                let mut blocks = vec![json!({"type": "text", "text": content})];
                blocks.extend(images.iter().map(|data| image_json(data)));
                results.push(json!({"type": "tool_result", "tool_use_id": id, "content": blocks, "is_error": is_error}));
            }
        }
    }
    results.extend(others);
    if results.is_empty() {
        results.push(json!({"type": "text", "text": "(empty)"}));
    }
    json!({"role": message.role, "content": results})
}

/// Caches the conversation so far: the next request reuses everything before it.
fn mark_last_block(messages: &mut [Value]) {
    let Some(last) = messages.last_mut() else {
        return;
    };
    if let Some(block) = last["content"]
        .as_array_mut()
        .and_then(|blocks| blocks.last_mut())
    {
        if block.is_object() && block["type"] != "thinking" && block["type"] != "redacted_thinking"
        {
            block["cache_control"] = json!({"type": "ephemeral"});
        }
    }
}

/// Rebuilds the assistant turn from stream events.
#[derive(Default)]
pub(crate) struct Stream {
    blocks: BTreeMap<u64, Value>,
    arguments: BTreeMap<u64, String>,
    stop: String,
    notice: Option<String>,
    usage: Usage,
}

impl Stream {
    pub(crate) fn event(
        &mut self,
        event: &Event,
        emit: &dyn Fn(StreamEvent),
    ) -> Result<(), String> {
        let data: Value = serde_json::from_str(&event.data)
            .map_err(|_| "Anthropic sent an unreadable response.".to_string())?;
        let index = data["index"].as_u64().unwrap_or(0);
        match data["type"].as_str().unwrap_or(&event.name) {
            "message_start" => self.add_usage(&data["message"]["usage"]),
            "content_block_start" => {
                let block = data["content_block"].clone();
                if block["type"] == "tool_use" {
                    let name = block["name"].as_str().unwrap_or_default().to_string();
                    emit(StreamEvent::ToolStarted { name });
                    self.arguments.insert(index, String::new());
                }
                self.blocks.insert(index, block);
            }
            "content_block_delta" => self.delta(index, &data["delta"], emit),
            "content_block_stop" => self.close(index),
            "message_delta" => {
                if let Some(stop) = data["delta"]["stop_reason"].as_str() {
                    self.stop = stop.into();
                }
                if let Some(explanation) = data["delta"]["stop_details"]["explanation"].as_str() {
                    self.notice = Some(explanation.into());
                }
                self.add_usage(&data["usage"]);
            }
            "error" => {
                let message = data["error"]["message"].as_str().unwrap_or("unknown error");
                return Err(format!("Anthropic stopped the reply: {message}"));
            }
            _ => {}
        }
        Ok(())
    }

    fn delta(&mut self, index: u64, delta: &Value, emit: &dyn Fn(StreamEvent)) {
        let Some(block) = self.blocks.get_mut(&index) else {
            return;
        };
        let append = |block: &mut Value, field: &str, text: &str| {
            let current = block[field].as_str().unwrap_or_default().to_string();
            block[field] = Value::String(current + text);
        };
        match delta["type"].as_str().unwrap_or_default() {
            "text_delta" => {
                let text = delta["text"].as_str().unwrap_or_default();
                append(block, "text", text);
                emit(StreamEvent::Text { text: text.into() });
            }
            "input_json_delta" => {
                let partial = delta["partial_json"].as_str().unwrap_or_default();
                self.arguments.entry(index).or_default().push_str(partial);
            }
            "thinking_delta" => append(
                block,
                "thinking",
                delta["thinking"].as_str().unwrap_or_default(),
            ),
            "signature_delta" => block["signature"] = delta["signature"].clone(),
            _ => {}
        }
    }

    fn close(&mut self, index: u64) {
        let (Some(arguments), Some(block)) =
            (self.arguments.get(&index), self.blocks.get_mut(&index))
        else {
            return;
        };
        if let Part::ToolCall { input, .. } =
            wire::tool_call(String::new(), String::new(), arguments)
        {
            block["input"] = input;
        }
    }

    fn add_usage(&mut self, usage: &Value) {
        let read = |field: &str| usage[field].as_u64().unwrap_or(0);
        self.usage.input_tokens += read("input_tokens") + read("cache_creation_input_tokens");
        self.usage.cached_tokens += read("cache_read_input_tokens");
        self.usage.output_tokens = self.usage.output_tokens.max(read("output_tokens"));
    }

    pub(crate) fn finish(self, model: &str) -> Reply {
        let mut parts = vec![];
        for (index, block) in &self.blocks {
            match block["type"].as_str().unwrap_or_default() {
                "text" => parts.push(Part::Text {
                    text: block["text"].as_str().unwrap_or_default().into(),
                }),
                "tool_use" => parts.push(wire::tool_call(
                    block["id"].as_str().unwrap_or_default().into(),
                    block["name"].as_str().unwrap_or_default().into(),
                    self.arguments
                        .get(index)
                        .map(String::as_str)
                        .unwrap_or("{}"),
                )),
                _ => {}
            }
        }
        let content: Vec<Value> = self
            .blocks
            .into_values()
            .map(strip_empty_citations)
            .collect();
        Reply {
            message: Message {
                role: "assistant".into(),
                parts,
                raw: Some(wire::RawTurn {
                    provider: PROVIDER.into(),
                    model: model.into(),
                    content: Value::Array(content),
                }),
            },
            stop: match self.stop.as_str() {
                "tool_use" => "tools",
                "max_tokens" | "model_context_window_exceeded" => "length",
                "refusal" => "refusal",
                "pause_turn" => "paused",
                _ => "end",
            }
            .into(),
            notice: self.notice,
            usage: self.usage,
        }
    }
}

/// Streamed text blocks start with an empty citation list that requests reject.
fn strip_empty_citations(mut block: Value) -> Value {
    if let Some(object) = block.as_object_mut() {
        if object
            .get("citations")
            .is_some_and(|c| c.is_null() || c.as_array().is_some_and(Vec::is_empty))
        {
            object.remove("citations");
        }
    }
    block
}

#[cfg(test)]
mod tests {
    use super::*;

    fn replay(stream: &str) -> Reply {
        let mut accumulated = Stream::default();
        crate::assistant::sse::read_events(
            stream.as_bytes(),
            &std::sync::atomic::AtomicBool::new(false),
            |event| accumulated.event(&event, &|_| {}),
        )
        .unwrap();
        accumulated.finish("claude-opus-5-5")
    }

    const STREAM: &str = concat!(
        "event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":10,\"cache_read_input_tokens\":90,\"output_tokens\":1}}}\n\n",
        "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"thinking\",\"thinking\":\"\",\"signature\":\"\"}}\n\n",
        "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"signature_delta\",\"signature\":\"sig\"}}\n\n",
        "event: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":0}\n\n",
        "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":1,\"content_block\":{\"type\":\"text\",\"text\":\"\",\"citations\":[]}}\n\n",
        "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"text_delta\",\"text\":\"Splitting.\"}}\n\n",
        "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":2,\"content_block\":{\"type\":\"tool_use\",\"id\":\"tu_1\",\"name\":\"apply_edits\",\"input\":{}}}\n\n",
        "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":2,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"{\\\"edits\\\":\"}}\n\n",
        "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":2,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"[]}\"}}\n\n",
        "event: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":2}\n\n",
        "event: message_delta\ndata: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"tool_use\"},\"usage\":{\"output_tokens\":42}}\n\n",
        "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n",
    );

    #[test]
    fn streamed_turns_keep_thinking_text_and_tool_calls() {
        let reply = replay(STREAM);
        assert_eq!(reply.stop, "tools");
        assert_eq!(reply.message.text(), "Splitting.");
        assert_eq!(reply.usage.cached_tokens, 90);
        assert_eq!(reply.usage.output_tokens, 42);
        let Part::ToolCall {
            name,
            input,
            invalid,
            ..
        } = &reply.message.parts[1]
        else {
            panic!("expected a tool call");
        };
        assert_eq!(name, "apply_edits");
        assert_eq!(input, &json!({"edits": []}));
        assert!(invalid.is_none());
        let raw = &reply.message.raw.as_ref().unwrap().content;
        assert_eq!(raw[0]["signature"], "sig");
        assert!(raw[1].get("citations").is_none());
        assert_eq!(raw[2]["input"], json!({"edits": []}));
    }

    #[test]
    fn refusals_carry_the_explanation() {
        let reply = replay("data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"refusal\",\"stop_details\":{\"type\":\"refusal\",\"explanation\":\"Declined.\"}},\"usage\":{}}\n\n");
        assert_eq!(reply.stop, "refusal");
        assert_eq!(reply.notice.as_deref(), Some("Declined."));
    }

    #[test]
    fn errors_in_the_stream_end_the_request() {
        let mut stream = Stream::default();
        let event = Event {
            name: "error".into(),
            data: "{\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}".into(),
        };
        assert!(stream
            .event(&event, &|_| {})
            .unwrap_err()
            .contains("Overloaded"));
    }
}
