//! The MCP side: lists Shrapwill's tools and manual, and runs tools in the app.
use crate::{
    app::{Answer, App, Connector},
    catalog,
};
use rmcp::{
    model::{
        CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
        InitializeResult, ListResourcesResult, ListToolsResult, PaginatedRequestParams,
        ProgressNotificationParam, ReadResourceRequestParams, ReadResourceResponse,
        ReadResourceResult, ResourceContents, ServerCapabilities,
    },
    service::RequestContext,
    ErrorData as McpError, RoleServer, ServerHandler,
};
use std::{
    path::PathBuf,
    sync::{atomic::AtomicU64, Arc},
};

pub struct Shrapwill<C: Connector> {
    data: PathBuf,
    app: Arc<App<C>>,
}

impl<C: Connector> Shrapwill<C> {
    pub fn new(data: PathBuf, connector: C) -> Self {
        let app = Arc::new(App::new(data.clone(), connector));
        Self { data, app }
    }
}

/// The text and pictures an AI app receives for a call.
pub fn result(answer: Answer) -> CallToolResult {
    let mut content = vec![ContentBlock::text(answer.text)];
    for image in answer.images {
        content.push(ContentBlock::image(image, "image/jpeg"));
    }
    if answer.is_error {
        CallToolResult::error(content)
    } else {
        CallToolResult::success(content)
    }
}

/// The AI app's name, shown in Shrapwill while it works ("Claude is editing").
fn client_name(context: &RequestContext<RoleServer>) -> String {
    let info = context.client_info();
    let name = info
        .map(|info| info.title.clone().unwrap_or(info.name))
        .unwrap_or_default();
    friendly(&name)
}

/// Turns names like `claude-ai` or `cursor-vscode` into what users call the app.
pub fn friendly(name: &str) -> String {
    let lower = name.to_lowercase();
    let known = [
        ("claude", "Claude"),
        ("codex", "Codex"),
        ("cursor", "Cursor"),
        ("windsurf", "Windsurf"),
        ("visual studio code", "VS Code"),
        ("vscode", "VS Code"),
    ];
    for (needle, friendly) in known {
        if lower.contains(needle) {
            return friendly.into();
        }
    }
    let trimmed = name.trim();
    if trimmed.is_empty() {
        "An AI app".into()
    } else {
        trimmed.chars().take(40).collect()
    }
}

impl<C: Connector> ServerHandler for Shrapwill<C> {
    fn get_info(&self) -> InitializeResult {
        let instructions = catalog::read(&self.data)
            .map(|catalog| catalog.instructions)
            .unwrap_or_else(|| catalog::SETUP.into());
        let capabilities = ServerCapabilities::builder()
            .enable_tools()
            .enable_resources()
            .build();
        InitializeResult::new(capabilities)
            .with_server_info(
                Implementation::new("shrapwill", env!("CARGO_PKG_VERSION"))
                    .with_title("Shrapwill video editor"),
            )
            .with_instructions(instructions)
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, McpError> {
        let tools = catalog::read(&self.data)
            .map(|catalog| catalog.tools)
            .unwrap_or_default();
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn list_resources(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListResourcesResult, McpError> {
        let resources = catalog::read(&self.data)
            .map(|catalog| catalog.resources.into_iter().map(|t| t.resource).collect())
            .unwrap_or_default();
        Ok(ListResourcesResult::with_all_items(resources))
    }

    async fn read_resource(
        &self,
        request: ReadResourceRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<ReadResourceResponse, McpError> {
        let topic = catalog::read(&self.data)
            .and_then(|catalog| {
                catalog
                    .resources
                    .into_iter()
                    .find(|topic| topic.resource.uri == request.uri)
            })
            .ok_or_else(|| McpError::resource_not_found("No such Shrapwill manual topic.", None))?;
        let contents = ResourceContents::text(topic.text, topic.resource.uri.clone());
        Ok(ReadResourceResult::new(vec![contents]).into())
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, McpError> {
        let known = catalog::read(&self.data)
            .is_some_and(|catalog| catalog.tools.iter().any(|tool| tool.name == request.name));
        if !known {
            let text = format!(
                "Shrapwill has no tool named {}. List the tools again.",
                request.name
            );
            return Ok(CallToolResult::error(vec![ContentBlock::text(text)]).into());
        }
        let input = serde_json::Value::Object(request.arguments.unwrap_or_default());
        let token = context.meta.get_progress_token();
        let peer = context.peer.clone();
        let step = Arc::new(AtomicU64::new(0));
        let progress = move |text: String| {
            let Some(token) = token.clone() else { return };
            let count = step.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
            let peer = peer.clone();
            let note = ProgressNotificationParam::new(token, count as f64).with_message(text);
            tokio::spawn(async move {
                let _ = peer.notify_progress(note).await;
            });
        };
        let client = client_name(&context);
        let answer = self
            .app
            .call(&client, &request.name, input, progress, context.ct.clone())
            .await;
        Ok(match answer {
            Ok(answer) => result(answer).into(),
            Err(message) => CallToolResult::error(vec![ContentBlock::text(message)]).into(),
        })
    }
}
