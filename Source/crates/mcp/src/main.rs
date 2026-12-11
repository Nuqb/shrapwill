//! `shrapwill-mcp.exe`: the MCP server outside AI apps start to use Shrapwill.
//!
//! It speaks MCP over standard input and output (both the 2026-07-28 revision and older
//! clients), lists the tools the Shrapwill app published, and runs each call in the app
//! over a local named pipe, starting Shrapwill when it is closed. See
//! `shrapwill_mcp_bridge` for the files and messages, and `docs/assistant.md`.
mod app;
mod catalog;
mod server;
#[cfg(test)]
mod tests;

use rmcp::{transport::stdio, ServiceExt};

#[tokio::main]
async fn main() {
    let Some(data) = shrapwill_mcp_bridge::data_dir() else {
        eprintln!("shrapwill-mcp: could not find the Shrapwill data folder (APPDATA is not set).");
        std::process::exit(1);
    };
    let server = server::Shrapwill::new(data, app::PipeConnector);
    match server.serve(stdio()).await {
        Ok(running) => {
            let _ = running.waiting().await;
        }
        Err(error) => {
            eprintln!("shrapwill-mcp: {error}");
            std::process::exit(1);
        }
    }
}
