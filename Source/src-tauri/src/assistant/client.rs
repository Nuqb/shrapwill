//! Sends one streamed request to the chosen provider and tracks cancellation.
use super::{
    anthropic, gemini, keys, openai, openai_responses,
    settings::{Provider, Settings},
    sse,
    wire::{Reply, SendRequest, StreamEvent},
};
use crate::speech::{http, secrets};
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{atomic::AtomicBool, Arc, Mutex, OnceLock},
    time::Duration,
};

const USER_AGENT: &str = "Shrapwill-Assistant/1";

/// Everything a provider needs for one request.
pub(crate) struct Call<'a> {
    pub agent: ureq::Agent,
    pub provider: Provider,
    pub endpoint: String,
    pub model: String,
    pub key: Option<String>,
    pub effort: String,
    pub request: &'a SendRequest,
    pub cancel: &'a AtomicBool,
    pub emit: &'a dyn Fn(StreamEvent),
}

impl Call<'_> {
    /// Posts a JSON body and streams its events into `on_event`.
    pub(crate) fn stream(
        &self,
        request: ureq::RequestBuilder<ureq::typestate::WithBody>,
        body: &Value,
        on_event: impl FnMut(sse::Event) -> Result<(), String>,
    ) -> Result<(), String> {
        let mut response = request
            .header("content-type", "application/json")
            .send(serde_json::to_vec(body).map_err(|e| e.to_string())?)
            .map_err(http::connection_error)?;
        if !response.status().is_success() {
            return Err(http::status_error(self.provider.name(), &mut response));
        }
        let reader = response
            .into_body()
            .into_with_config()
            .limit(sse::MAX_STREAM_BYTES)
            .reader();
        sse::read_events(reader, self.cancel, on_event)
    }

    /// Reads a small JSON document, such as a model list.
    pub(crate) fn get_json(
        &self,
        request: ureq::RequestBuilder<ureq::typestate::WithoutBody>,
    ) -> Result<Value, String> {
        let mut response = request.call().map_err(http::connection_error)?;
        if !response.status().is_success() {
            return Err(http::status_error(self.provider.name(), &mut response));
        }
        let text = response
            .body_mut()
            .with_config()
            .limit(8 * 1024 * 1024)
            .read_to_string()
            .map_err(http::connection_error)?;
        serde_json::from_str(&text)
            .map_err(|_| format!("{} returned an unreadable reply.", self.provider.name()))
    }

    fn redact(&self, error: String) -> String {
        match &self.key {
            Some(key) => secrets::redact(&error, key),
            None => error,
        }
    }
}

fn cancels() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    static CANCELS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
    CANCELS.get_or_init(Default::default)
}

/// Asks a running request to stop; it ends with the error `Cancelled`.
pub(crate) fn cancel(id: &str) {
    if let Some(flag) = cancels().lock().unwrap().get(id) {
        flag.store(true, std::sync::atomic::Ordering::Release);
    }
}

/// Builds the connection details for the saved provider.
fn prepare(
    settings: &Settings,
    timeout: Duration,
) -> Result<(Provider, String, String, Option<String>, ureq::Agent), String> {
    let provider = settings.provider()?;
    let model = settings.model(provider)?;
    let key = keys::resolve(settings, provider)?;
    let agent = http::agent_for(timeout, USER_AGENT);
    Ok((provider, settings.endpoint(provider), model, key, agent))
}

/// Sends `request` and returns the finished turn, streaming progress to `emit`.
pub(crate) fn send(
    settings: &Settings,
    request: &SendRequest,
    emit: &dyn Fn(StreamEvent),
) -> Result<Reply, String> {
    let (provider, endpoint, model, key, agent) = prepare(settings, Duration::from_secs(15 * 60))?;
    let flag = Arc::new(AtomicBool::new(false));
    cancels()
        .lock()
        .unwrap()
        .insert(request.id.clone(), flag.clone());
    let call = Call {
        agent,
        provider,
        endpoint,
        model,
        key,
        effort: settings.effort.clone(),
        request,
        cancel: &flag,
        emit,
    };
    let result = match provider {
        Provider::Anthropic => anthropic::send(&call),
        Provider::OpenAi => openai_responses::send(&call),
        Provider::Compatible => openai::send(&call),
        Provider::Gemini => gemini::send(&call),
    };
    cancels().lock().unwrap().remove(&request.id);
    result.map_err(|error| call.redact(error))
}

/// Model names offered by the provider, newest or recommended first where known.
pub(crate) fn models(settings: &Settings) -> Result<Vec<String>, String> {
    let (provider, endpoint, model, key, agent) = match prepare(settings, Duration::from_secs(30)) {
        Ok(prepared) => prepared,
        // Listing models must not require a model to be chosen already.
        Err(_) => {
            let provider = settings.provider()?;
            (
                provider,
                settings.endpoint(provider),
                String::new(),
                keys::resolve(settings, provider)?,
                http::agent_for(Duration::from_secs(30), USER_AGENT),
            )
        }
    };
    let request = SendRequest {
        id: String::new(),
        system: String::new(),
        messages: vec![],
        tools: vec![],
    };
    let call = Call {
        agent,
        provider,
        endpoint,
        model,
        key,
        effort: settings.effort.clone(),
        request: &request,
        cancel: &AtomicBool::new(false),
        emit: &|_| {},
    };
    let result = match provider {
        Provider::Anthropic => anthropic::models(&call),
        Provider::OpenAi | Provider::Compatible => openai::models(&call),
        Provider::Gemini => gemini::models(&call),
    };
    result.map_err(|error| call.redact(error))
}
