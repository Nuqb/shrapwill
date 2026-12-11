//! Reads server-sent events from a streaming model response.
use std::{
    io::{BufRead, BufReader, Read},
    sync::atomic::{AtomicBool, Ordering},
};

/// Largest response accepted from a provider in one request.
pub(crate) const MAX_STREAM_BYTES: u64 = 64 * 1024 * 1024;
/// Longest single event line; longer lines mean a malformed stream.
const MAX_LINE: usize = 8 * 1024 * 1024;

/// One event: its optional `event:` name and its joined `data:` lines.
#[derive(Debug, PartialEq)]
pub(crate) struct Event {
    pub name: String,
    pub data: String,
}

/// Calls `on_event` for each event until the stream ends, `[DONE]` arrives,
/// `cancel` is set, or `on_event` returns an error.
pub(crate) fn read_events(
    reader: impl Read,
    cancel: &AtomicBool,
    mut on_event: impl FnMut(Event) -> Result<(), String>,
) -> Result<(), String> {
    let mut lines = BufReader::new(reader);
    let mut name = String::new();
    let mut data: Vec<String> = Vec::new();
    let mut line = String::new();
    loop {
        if cancel.load(Ordering::Acquire) {
            return Err("Cancelled".into());
        }
        line.clear();
        let read = lines
            .read_line(&mut line)
            .map_err(|_| "The AI provider's response was interrupted.".to_string())?;
        if line.len() > MAX_LINE {
            return Err("The AI provider sent an unreadable response.".into());
        }
        let text = line.trim_end_matches(['\r', '\n']);
        if read == 0 || text.is_empty() {
            if !data.is_empty() {
                let event = Event {
                    name: std::mem::take(&mut name),
                    data: data.join("\n"),
                };
                data.clear();
                if event.data == "[DONE]" {
                    return Ok(());
                }
                on_event(event)?;
            }
            name.clear();
            if read == 0 {
                return Ok(());
            }
            continue;
        }
        if let Some(value) = text.strip_prefix("data:") {
            data.push(value.strip_prefix(' ').unwrap_or(value).to_string());
        } else if let Some(value) = text.strip_prefix("event:") {
            name = value.trim().to_string();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn collect(stream: &str) -> Vec<Event> {
        let mut events = vec![];
        read_events(stream.as_bytes(), &AtomicBool::new(false), |event| {
            events.push(event);
            Ok(())
        })
        .unwrap();
        events
    }

    #[test]
    fn events_are_split_on_blank_lines() {
        let events =
            collect("event: ping\ndata: {\"a\":1}\n\n: comment\ndata: x\r\ndata: y\r\n\r\n");
        assert_eq!(
            events,
            vec![
                Event {
                    name: "ping".into(),
                    data: "{\"a\":1}".into()
                },
                Event {
                    name: String::new(),
                    data: "x\ny".into()
                },
            ]
        );
    }

    #[test]
    fn done_marker_and_unterminated_final_event_end_the_stream() {
        assert_eq!(collect("data: 1\n\ndata: [DONE]\n\ndata: 2\n\n").len(), 1);
        assert_eq!(collect("data: last").len(), 1);
    }

    #[test]
    fn cancellation_stops_reading() {
        let result = read_events("data: 1\n\n".as_bytes(), &AtomicBool::new(true), |_| Ok(()));
        assert_eq!(result.unwrap_err(), "Cancelled");
    }
}
