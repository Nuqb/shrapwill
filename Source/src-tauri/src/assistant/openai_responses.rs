//! OpenAI's Responses API with streamed replies. OpenAI's reasoning models only
//! accept function tools here, not through Chat Completions. Nothing is stored
//! by OpenAI (`store: false`); each assistant turn keeps its output items,
//! including encrypted reasoning, and replays them unchanged on the next request.
use super::{
    client::Call,
    sse::Event,
    wire::{self, Message, Part, Reply, StreamEvent, ToolSpec, Usage},
};
use serde_json::{json, Value};

const PROVIDER: &str = "openai";

pub(crate) fn send(call: &Call) -> Result<Reply, String> {
    let body = body(call);
    let mut request = call.agent.post(format!("{}/responses", call.endpoint));
    if let Some(key) = &call.key {
        request = request.header("authorization", format!("Bearer {key}"));
    }
    let mut stream = Stream::default();
    call.stream(request, &body, |event| stream.event(&event, call.emit))?;
    Ok(stream.finish(&call.model))
}

pub(crate) fn body(call: &Call) -> Value {
    let request = call.request;
    let input: Vec<Value> = request
        .messages
        .iter()
        .flat_map(|message| message_json(message, &call.model))
        .collect();
    let mut body = json!({
        "model": call.model,
        "stream": true,
        "store": false,
        "instructions": request.system,
        "input": input,
        "include": ["reasoning.encrypted_content"],
    });
    if !request.tools.is_empty() {
        body["tools"] = request.tools.iter().map(tool_json).collect();
    }
    body
}

/// Function tools default to strict schemas here; the editor's schemas are not
/// written for strict mode, so it is turned off as in Chat Completions.
fn tool_json(tool: &ToolSpec) -> Value {
    json!({
        "type": "function",
        "name": tool.name,
        "description": tool.description,
        "parameters": tool.schema,
        "strict": false,
    })
}

fn image_json(data: &str) -> Value {
    json!({"type": "input_image", "image_url": format!("data:image/jpeg;base64,{data}")})
}

/// One conversation turn as Responses input items: tool results become
/// `function_call_output` items, and any pictures follow in a user message.
fn message_json(message: &Message, model: &str) -> Vec<Value> {
    if message.role == "assistant" {
        return assistant_json(message, model);
    }
    let mut items = vec![];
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
                let output = if *is_error {
                    format!("Error: {text}")
                } else {
                    text.clone()
                };
                items
                    .push(json!({"type": "function_call_output", "call_id": id, "output": output}));
                content.extend(images.iter().map(|data| image_json(data)));
            }
            Part::Text { text } if !text.is_empty() => {
                content.push(json!({"type": "input_text", "text": text}))
            }
            Part::Image { data } => content.push(image_json(data)),
            _ => {}
        }
    }
    if !content.is_empty() {
        items.push(json!({"role": "user", "content": content}));
    }
    items
}

/// The model's own output items when it wrote this turn, otherwise the turn
/// rebuilt from its text and tool calls.
fn assistant_json(message: &Message, model: &str) -> Vec<Value> {
    if let Some(Value::Array(items)) = message.raw_for(PROVIDER, model) {
        return items.clone();
    }
    let mut items = vec![];
    let text = message.text();
    if !text.is_empty() {
        items
            .push(json!({"role": "assistant", "content": [{"type": "output_text", "text": text}]}));
    }
    for part in &message.parts {
        if let Part::ToolCall {
            id, name, input, ..
        } = part
        {
            items.push(json!({
                "type": "function_call",
                "call_id": id,
                "name": name,
                "arguments": input.to_string(),
            }));
        }
    }
    items
}

#[derive(Default)]
pub(crate) struct Stream {
    /// Finished output items in order, as OpenAI sent them.
    items: Vec<Value>,
    /// `completed`, `incomplete`, or the reason a reply was cut short.
    status: String,
    incomplete_reason: String,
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
        match data["type"].as_str().unwrap_or(event.name.as_str()) {
            "response.output_text.delta" => {
                if let Some(text) = data["delta"].as_str().filter(|t| !t.is_empty()) {
                    emit(StreamEvent::Text { text: text.into() });
                }
            }
            "response.output_item.added" => {
                let item = &data["item"];
                if item["type"] == "function_call" {
                    let name = item["name"].as_str().unwrap_or_default();
                    emit(StreamEvent::ToolStarted { name: name.into() });
                }
            }
            "response.output_item.done" => self.items.push(data["item"].clone()),
            "response.completed" | "response.incomplete" => self.finished(&data["response"]),
            "response.failed" => {
                let message = data["response"]["error"]["message"]
                    .as_str()
                    .unwrap_or("the request failed");
                return Err(format!("The AI service stopped the reply: {message}"));
            }
            "error" => {
                let message = data["message"]
                    .as_str()
                    .or(data["error"]["message"].as_str())
                    .unwrap_or("unknown error");
                return Err(format!("The AI service stopped the reply: {message}"));
            }
            _ => {}
        }
        Ok(())
    }

    fn finished(&mut self, response: &Value) {
        self.status = response["status"].as_str().unwrap_or_default().into();
        self.incomplete_reason = response["incomplete_details"]["reason"]
            .as_str()
            .unwrap_or_default()
            .into();
        let usage = &response["usage"];
        self.usage.input_tokens = usage["input_tokens"].as_u64().unwrap_or(0);
        self.usage.output_tokens = usage["output_tokens"].as_u64().unwrap_or(0);
        self.usage.cached_tokens = usage["input_tokens_details"]["cached_tokens"]
            .as_u64()
            .unwrap_or(0);
    }

    pub(crate) fn finish(self, model: &str) -> Reply {
        let mut parts = vec![];
        for (index, item) in self.items.iter().enumerate() {
            match item["type"].as_str() {
                Some("message") => {
                    let text = message_text(item);
                    if !text.is_empty() {
                        parts.push(Part::Text { text });
                    }
                }
                Some("function_call") => {
                    let id = item["call_id"]
                        .as_str()
                        .map(String::from)
                        .unwrap_or_else(|| format!("call_{index}"));
                    let name = item["name"].as_str().unwrap_or_default().to_string();
                    let arguments = item["arguments"].as_str().unwrap_or_default();
                    parts.push(wire::tool_call(id, name, arguments));
                }
                _ => {}
            }
        }
        let has_calls = parts.iter().any(|p| matches!(p, Part::ToolCall { .. }));
        let refused = self.items.iter().any(has_refusal);
        let stop = match (self.status.as_str(), self.incomplete_reason.as_str()) {
            ("incomplete", "content_filter") => "refusal",
            ("incomplete", _) => "length",
            _ if refused => "refusal",
            _ if has_calls => "tools",
            _ => "end",
        };
        Reply {
            message: Message {
                role: "assistant".into(),
                parts,
                raw: Some(wire::RawTurn {
                    provider: PROVIDER.into(),
                    model: model.into(),
                    content: Value::Array(self.items),
                }),
            },
            stop: stop.into(),
            notice: None,
            usage: self.usage,
        }
    }
}

fn message_text(item: &Value) -> String {
    item["content"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|part| match part["type"].as_str() {
            Some("output_text") => part["text"].as_str(),
            Some("refusal") => part["refusal"].as_str(),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("")
}

fn has_refusal(item: &Value) -> bool {
    item["content"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|part| part["type"] == "refusal")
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
        accumulated.finish("gpt-test")
    }

    #[test]
    fn streamed_items_become_text_tool_calls_and_raw_items() {
        let reply = replay(concat!(
            "event: response.output_item.done\n",
            "data: {\"type\":\"response.output_item.done\",\"item\":{\"type\":\"reasoning\",\"id\":\"rs_1\",\"encrypted_content\":\"xyz\",\"summary\":[]}}\n\n",
            "data: {\"type\":\"response.output_text.delta\",\"delta\":\"On it.\"}\n\n",
            "data: {\"type\":\"response.output_item.done\",\"item\":{\"type\":\"message\",\"role\":\"assistant\",\"content\":[{\"type\":\"output_text\",\"text\":\"On it.\"}]}}\n\n",
            "data: {\"type\":\"response.output_item.added\",\"item\":{\"type\":\"function_call\",\"name\":\"seek\"}}\n\n",
            "data: {\"type\":\"response.output_item.done\",\"item\":{\"type\":\"function_call\",\"call_id\":\"call_a\",\"name\":\"seek\",\"arguments\":\"{\\\"frame\\\":10}\"}}\n\n",
            "data: {\"type\":\"response.completed\",\"response\":{\"status\":\"completed\",\"usage\":{\"input_tokens\":5,\"output_tokens\":7,\"input_tokens_details\":{\"cached_tokens\":2}}}}\n\n",
        ));
        assert_eq!(reply.stop, "tools");
        assert_eq!(reply.message.text(), "On it.");
        assert_eq!(reply.usage.output_tokens, 7);
        assert_eq!(reply.usage.cached_tokens, 2);
        assert_eq!(
            reply.message.parts[1],
            Part::ToolCall {
                id: "call_a".into(),
                name: "seek".into(),
                input: json!({"frame": 10}),
                invalid: None,
            }
        );
        let raw = reply.message.raw_for(PROVIDER, "gpt-test").unwrap();
        assert_eq!(raw[0]["encrypted_content"], "xyz");
        assert_eq!(assistant_json(&reply.message, "gpt-test").len(), 3);
    }

    #[test]
    fn incomplete_replies_report_their_reason() {
        let reply = replay(
            "data: {\"type\":\"response.incomplete\",\"response\":{\"status\":\"incomplete\",\"incomplete_details\":{\"reason\":\"max_output_tokens\"}}}\n\n",
        );
        assert_eq!(reply.stop, "length");
    }

    #[test]
    fn failures_surface_the_service_message() {
        let mut stream = Stream::default();
        let error = stream
            .event(
                &Event {
                    name: String::new(),
                    data: "{\"type\":\"response.failed\",\"response\":{\"error\":{\"message\":\"Bad model\"}}}".into(),
                },
                &|_| {},
            )
            .unwrap_err();
        assert!(error.contains("Bad model"));
    }

    #[test]
    fn tool_results_become_outputs_with_pictures_after_them() {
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
        let items = message_json(&message, "gpt-test");
        assert_eq!(items[0]["type"], "function_call_output");
        assert_eq!(items[0]["call_id"], "call_a");
        assert_eq!(items[1]["role"], "user");
        assert!(items[1]["content"][0]["image_url"]
            .as_str()
            .unwrap()
            .starts_with("data:image/jpeg;base64,"));
    }

    #[test]
    fn turns_from_another_model_are_rebuilt() {
        let message = Message {
            role: "assistant".into(),
            parts: vec![
                Part::Text { text: "Hi".into() },
                Part::ToolCall {
                    id: "toolu_1".into(),
                    name: "seek".into(),
                    input: json!({"frame": 3}),
                    invalid: None,
                },
            ],
            raw: None,
        };
        let items = assistant_json(&message, "gpt-test");
        assert_eq!(items[0]["content"][0]["type"], "output_text");
        assert_eq!(items[1]["type"], "function_call");
        assert_eq!(items[1]["call_id"], "toolu_1");
    }
}
