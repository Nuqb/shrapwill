//! HTTPS requests for speech model downloads, cloud transcription and the optional
//! AI assistant. Nothing here runs unless the user downloads a model or chooses a
//! cloud provider.

use std::time::Duration;
use url::Url;

pub(crate) type Response = ureq::http::Response<ureq::Body>;

const USER_AGENT: &str = "Shrapwill-Speech/1";

/// An agent that never follows redirects on its own and reports HTTP errors as responses.
pub(super) fn agent(timeout: Duration) -> ureq::Agent {
    agent_for(timeout, USER_AGENT)
}

/// Like [`agent`], identifying a different part of the editor.
pub(crate) fn agent_for(timeout: Duration, user_agent: &str) -> ureq::Agent {
    ureq::Agent::config_builder()
        .https_only(false)
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_global(Some(timeout))
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(120)))
        .timeout_per_read(Some(Duration::from_secs(30)))
        .user_agent(user_agent)
        .build()
        .into()
}

/// Requests a URL over HTTPS, following redirects only to hosts `allowed` accepts.
pub(super) fn get_from(
    url: &str,
    timeout: Duration,
    allowed: impl Fn(&str) -> bool,
) -> Result<Response, String> {
    let agent = agent(timeout);
    let mut url = Url::parse(url).map_err(|e| e.to_string())?;
    for _ in 0..6 {
        if url.scheme() != "https" || !url.host_str().is_some_and(&allowed) {
            return Err("The download was redirected to an unexpected address.".into());
        }
        let response = agent.get(url.as_str()).call().map_err(connection_error)?;
        if !response.status().is_redirection() {
            return Ok(response);
        }
        let location = response
            .headers()
            .get("location")
            .and_then(|value| value.to_str().ok())
            .ok_or("The download returned an invalid redirect.")?;
        url = url
            .join(location)
            .map_err(|_| "The download returned an invalid redirect.")?;
    }
    Err("The download was redirected too many times.".into())
}

pub(crate) fn connection_error(_: ureq::Error) -> String {
    "Could not connect. Check your internet connection and try again.".into()
}

/// Explains an unsuccessful response from a transcription service.
pub(crate) fn status_error(service: &str, response: &mut Response) -> String {
    let status = response.status().as_u16();
    let detail = response
        .body_mut()
        .with_config()
        .limit(16 * 1024)
        .read_to_string()
        .ok()
        .and_then(|body| service_message(&body))
        .map(|message| format!(" ({message})"))
        .unwrap_or_default();
    match status {
        401 | 403 => format!("{service} rejected the API key{detail}."),
        402 => format!("{service} reports a billing or credit problem{detail}."),
        413 => format!("{service} rejected the audio as too large{detail}."),
        429 => format!("{service} is rate limiting requests. Try again shortly{detail}."),
        500..=599 => format!("{service} had a server problem. Try again later{detail}."),
        _ => format!("{service} returned error {status}{detail}."),
    }
}

/// Picks a short human-readable message out of a JSON error body.
fn service_message(body: &str) -> Option<String> {
    let json: serde_json::Value = serde_json::from_str(body).ok()?;
    let candidates = [
        json.pointer("/error/message"),
        json.pointer("/detail/message"),
        json.pointer("/err_msg"),
        json.pointer("/error"),
        json.pointer("/detail"),
        json.pointer("/message"),
    ];
    let message = candidates.into_iter().flatten().find_map(|v| v.as_str())?;
    let message: String = message.chars().take(200).collect();
    (!message.trim().is_empty()).then_some(message)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn service_messages_are_found_in_common_error_shapes() {
        assert_eq!(
            service_message(r#"{"error":{"message":"Bad key"}}"#).as_deref(),
            Some("Bad key")
        );
        assert_eq!(
            service_message(r#"{"err_msg":"Nope"}"#).as_deref(),
            Some("Nope")
        );
        assert_eq!(
            service_message(r#"{"detail":{"message":"Quota"}}"#).as_deref(),
            Some("Quota")
        );
        assert_eq!(service_message("not json"), None);
    }
}
