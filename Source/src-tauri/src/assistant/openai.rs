//! Chat Completions with streamed replies, for local and OpenAI-compatible
//! servers such as Ollama and LM Studio. OpenAI itself uses the Responses API
//! (`openai_responses.rs`); its model list is read here for both.
use super::{
    client::Call,
    sse::Event,
    wire::{self, Message, Part, Reply, StreamEvent, ToolSpec, Usage},
};
use serde_json::{json, Value};
use std::collections::BTreeMap;

pub(crate) fn send(call: &Call) -> Result<Reply, String> {
    let body = body(call);
    let mut request = call
        .agent
        .post(format!("{}/chat/completions", call.endpoint));
    if let Some(key) = &call.key {
        request = request.header("authorization", format!("Bearer {key}"));
    }
    let mut stream = Stream::default();
    call.stream(request, &body, |event| stream.event(&event, call.emit))?;
    Ok(stream.finish())
}

pub(crate) fn models(call: &Call) -> Result<Vec<String>, String> {
    let mut request = call.agent.get(format!("{}/models", call.endpoint));
    if let Some(key) = &call.key {
        request = request.header("authorization", format!("Bearer {key}"));
    }
    let list = call.get_json(request)?;
    let mut models: Vec<String> = list["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|model| model["id"].as_str().map(String::from))
        .collect();
    models.sort();
    Ok(models)
}

pub(crate) fn body(call: &Call) -> Value {
    let request = call.request;
    let mut messages = vec![json!({"role": "system", "content": request.system})];
    for message in &request.messages {
        messages.extend(message_json(message));
    }
    let mut body = json!({
        "model": call.model,
        "stream": true,
        "messages": messages,
    });
    if !request.tools.is_empty() {
        body["tools"] = request.tools.iter().map(tool_json).collect();
    }
    body
}

fn tool_json(tool: &ToolSpec) -> Value {
    json!({"type": "function", "function": {
        "name": tool.name,
        "description": tool.description,
        "parameters": tool.schema,
    }})
}

fn image_json(data: &str) -> Value {
    json!({"type": "image_url", "image_url": {"url": format!("data:image/jpeg;base64,{data}")}})
}

/// One conversation turn as Chat Completions messages: tool results become
/// `tool` messages, and any pictures follow in a user message.
fn message_json(message: &Message) -> Vec<Value> {
    if message.role == "assistant" {
        let calls: Vec<Value> = message
            .parts
            .iter()
            .filter_map(|part| match part {
                Part::ToolCall {
                    id, name, input, ..
                } => Some(json!({"id": id, "type": "function", "function": {
                    "name": name, "arguments": input.to_string(),
                }})),
                _ => None,
            })
            .collect();
        let text = message.text();
        let mut turn = json!({"role": "assistant", "content": if text.is_empty() { Value::Null } else { text.into() }});
        if !calls.is_empty() {
            turn["tool_calls"] = calls.into();
        }
        return vec![turn];
    }
    let mut turns = vec![];
    let mut content = vec![];
    for part in &message.parts {
        match part {
            Part::ToolResult {
                id,
                content: text,
                images,
                is_error,
                ..
            } => {
                let text = if *is_error {
                    format!("Error: {text}")
                } else {
                    text.clone()
                };
                turns.push(json!({"role": "tool", "tool_call_id": id, "content": text}));
                content.extend(images.iter().map(|data| image_json(data)));
            }
            Part::Text { text } if !text.is_empty() => {
                content.push(json!({"type": "text", "text": text}))
            }
            Part::Image { data } => content.push(image_json(data)),
            _ => {}
        }
    }
    if !content.is_empty() {
        turns.push(json!({"role": "user", "content": content}));
    }
    turns
}

#[derive(Default)]
struct PendingCall {
    id: String,
    name: String,
    arguments: String,
}

#[derive(Default)]
pub(crate) struct Stream {
    text: String,
    calls: BTreeMap<u64, PendingCall>,
    finish: String,
    usage: Usage,
}

impl Stream {
    pub(crate) fn event(
        &mut self,
        event: &Event,
        emit: &dyn Fn(StreamEvent),
    ) -> Result<(), String> {
        let data: Value = serde_json::from_str(&event.data)
            .map_err(|_| "The AI service sent an unreadable response.".to_string())?;
        if let Some(message) = data["error"]["message"].as_str() {
            return Err(format!("The AI service stopped the reply: {message}"));
        }
        if let Some(usage) = data.get("usage").filter(|u| u.is_object()) {
            self.usage.input_tokens = usage["prompt_tokens"].as_u64().unwrap_or(0);
            self.usage.output_tokens = usage["completion_tokens"].as_u64().unwrap_or(0);
            self.usage.cached_tokens = usage["prompt_tokens_details"]["cached_tokens"]
                .as_u64()
                .unwrap_or(0);
        }
        let Some(choice) = data["choices"].get(0) else {
            return Ok(());
        };
        let delta = &choice["delta"];
        if let Some(text) = delta["content"].as_str().filter(|t| !t.is_empty()) {
            self.text.push_str(text);
            emit(StreamEvent::Text { text: text.into() });
        }
        for call in delta["tool_calls"].as_array().into_iter().flatten() {
            let index = call["index"].as_u64().unwrap_or(self.calls.len() as u64);
            let pending = self.calls.entry(index).or_default();
            if let Some(id) = call["id"].as_str() {
                pending.id = id.into();
            }
            if let Some(name) = call["function"]["name"].as_str() {
                if pending.name.is_empty() {
                    emit(StreamEvent::ToolStarted { name: name.into() });
                }
                pending.name.push_str(name);
            }
            if let Some(arguments) = call["function"]["arguments"].as_str() {
                pending.arguments.push_str(arguments);
            }
        }
        if let Some(finish) = choice["finish_reason"].as_str() {
            self.finish = finish.into();
        }
        Ok(())
    }

    pub(crate) fn finish(self) -> Reply {
        let mut parts = vec![];
        if !self.text.is_empty() {
            parts.push(Part::Text { text: self.text });
        }
        let has_calls = !self.calls.is_empty();
        for (index, call) in self.calls {
            let id = if call.id.is_empty() {
                format!("call_{index}")
            } else {
                call.id
            };
            parts.push(wire::tool_call(id, call.name, &call.arguments));
        }
        let stop = match self.finish.as_str() {
            "length" => "length",
            "content_filter" => "refusal",
            _ if has_calls => "tools",
            _ => "end",
        };
        Reply {
            message: Message {
                role: "assistant".into(),
                parts,
                raw: None,
            },
            stop: stop.into(),
            notice: None,
            usage: self.usage,
        }
    }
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
        accumulated.finish()
    }

    #[test]
    fn streamed_tool_calls_are_assembled_by_index() {
        let reply = replay(concat!(
            "data: {\"choices\":[{\"delta\":{\"content\":\"On it.\"}}]}\n\n",
            "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"call_a\",\"function\":{\"name\":\"seek\",\"arguments\":\"{\\\"fra\"}}]}}]}\n\n",
            "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"function\":{\"arguments\":\"me\\\":10}\"}}]}}]}\n\n",
            "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"tool_calls\"}]}\n\n",
            "data: {\"choices\":[],\"usage\":{\"prompt_tokens\":5,\"completion_tokens\":7}}\n\n",
            "data: [DONE]\n\n",
        ));
        assert_eq!(reply.stop, "tools");
        assert_eq!(reply.message.text(), "On it.");
        assert_eq!(reply.usage.output_tokens, 7);
        assert_eq!(
            reply.message.parts[1],
            Part::ToolCall {
                id: "call_a".into(),
                name: "seek".into(),
                input: json!({"frame": 10}),
                invalid: None,
            }
        );
    }

    #[test]
    fn tool_results_become_tool_messages_with_pictures_after_them() {
        let message = Message {
            role: "user".into(),
            parts: vec![Part::ToolResult {
                id: "call_a".into(),
                name: "view_frames".into(),
                content: "One frame.".into(),
                images: vec!["AAAA".into()],
                is_error: false,
            }],
            raw: None,
        };
        let turns = message_json(&message);
        assert_eq!(turns[0]["role"], "tool");
        assert_eq!(turns[0]["tool_call_id"], "call_a");
        assert_eq!(turns[1]["role"], "user");
        assert!(turns[1]["content"][0]["image_url"]["url"]
            .as_str()
            .unwrap()
            .starts_with("data:image/jpeg;base64,"));
    }
}
