//! Lets outside AI apps (Claude, Codex, Cursor and others) use Shrapwill through
//! `shrapwill-mcp.exe`, an MCP server those apps start.
//!
//! Off by default. When the user turns on "Other AI apps", the
//! interface calls [`commands::mcp_start`] with the tool catalog. This module then writes
//! the catalog and bridge files (see `shrapwill_mcp_bridge`) and listens on a named pipe
//! that refuses remote clients and requires a token that changes every start. Each call
//! is handed to the interface as an `mcp-request` event and answered with `mcp_reply`;
//! the interface runs it with the same tools and approvals as the built-in agent.
//! Shrapwill makes no network connections for this feature.
mod bridge;
pub(crate) mod clients;
pub(crate) mod commands;
pub(crate) mod install;

use serde::Serialize;
use serde_json::Value;
use shrapwill_mcp_bridge::ServerMessage;
use std::{collections::HashMap, sync::Mutex};
use tokio::sync::{mpsc, watch};

/// A call from an outside AI app that the interface has not answered yet.
struct Call {
    connection: u64,
    /// The id the MCP server gave the call.
    id: String,
    out: mpsc::UnboundedSender<ServerMessage>,
    request: Request,
}

/// What the interface receives for each call.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Request {
    key: String,
    tool: String,
    input: Value,
    /// The AI app's name, such as "Claude".
    client: String,
}

#[derive(Default)]
pub(crate) struct McpState {
    calls: Mutex<HashMap<String, Call>>,
    /// Stops the listener and its connections when sent `true`.
    running: Mutex<Option<watch::Sender<bool>>>,
}
