//! Drives the server the way AI apps do, over JSON-RPC lines, against a fake Shrapwill.
use crate::{app::Connector, catalog::tests::SAMPLE, server::Shrapwill};
use rmcp::ServiceExt;
use serde_json::{json, Value};
use shrapwill_mcp_bridge::{
    read_message, write_message, BridgeInfo, ClientMessage, ServerMessage, BRIDGE_FILE,
    CATALOG_FILE, PROTOCOL,
};
use std::{
    path::Path,
    sync::{Arc, Mutex},
};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream};

/// How the fake app answers a call.
#[derive(Clone, Copy)]
enum Fake {
    Answer,
    Closed,
}

#[derive(Clone)]
struct FakeApp {
    mode: Fake,
    /// Each call the app received, as (client, tool, input).
    seen: Arc<Mutex<Vec<(String, String, Value)>>>,
    launched: Arc<Mutex<Vec<String>>>,
}

impl Connector for FakeApp {
    type Stream = DuplexStream;

    fn open(&self, _pipe: &str) -> std::io::Result<DuplexStream> {
        if matches!(self.mode, Fake::Closed) {
            return Err(std::io::ErrorKind::NotFound.into());
        }
        let (mine, theirs) = tokio::io::duplex(1 << 20);
        tokio::spawn(fake_app(theirs, self.seen.clone()));
        Ok(mine)
    }

    fn launch(&self, program: &str) -> std::io::Result<()> {
        self.launched.lock().unwrap().push(program.into());
        Err(std::io::Error::other("not in tests"))
    }
}

async fn fake_app(stream: DuplexStream, seen: Arc<Mutex<Vec<(String, String, Value)>>>) {
    let (read, mut write) = tokio::io::split(stream);
    let mut reader = BufReader::new(read);
    let Ok(Some(ClientMessage::Hello { token, client, .. })) = read_message(&mut reader).await
    else {
        return;
    };
    assert_eq!(token, "secret");
    let welcome = ServerMessage::Welcome {
        app_version: "0.12.0".into(),
    };
    write_message(&mut write, &welcome).await.unwrap();
    while let Ok(Some(ClientMessage::Call { id, tool, input })) = read_message(&mut reader).await {
        seen.lock()
            .unwrap()
            .push((client.clone(), tool.clone(), input));
        let progress = ServerMessage::Progress {
            id: id.clone(),
            text: "Exporting 50%".into(),
        };
        write_message(&mut write, &progress).await.unwrap();
        let result = ServerMessage::Result {
            id,
            text: format!("ran {tool}"),
            images: vec!["AAAA".into()],
            is_error: tool == "broken",
        };
        write_message(&mut write, &result).await.unwrap();
    }
}

fn data_folder(enabled: bool) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    if enabled {
        std::fs::write(dir.path().join(CATALOG_FILE), SAMPLE).unwrap();
        let bridge = BridgeInfo {
            protocol: PROTOCOL,
            pipe: r"\\.\pipe\test".into(),
            token: "secret".into(),
            launch: "C:/Apps/shrapwill.exe".into(),
            app_version: "0.12.0".into(),
        };
        std::fs::write(
            dir.path().join(BRIDGE_FILE),
            serde_json::to_vec(&bridge).unwrap(),
        )
        .unwrap();
    }
    dir
}

/// A connected AI app: sends requests and reads replies, one JSON object per line.
struct Client {
    write: tokio::io::WriteHalf<DuplexStream>,
    read: BufReader<tokio::io::ReadHalf<DuplexStream>>,
}

impl Client {
    async fn start(data: &Path, fake: FakeApp) -> Self {
        let (server_end, client_end) = tokio::io::duplex(1 << 20);
        let server = Shrapwill::new(data.to_path_buf(), fake);
        tokio::spawn(async move {
            if let Ok(running) = server.serve(server_end).await {
                let _ = running.waiting().await;
            }
        });
        let (read, write) = tokio::io::split(client_end);
        Self {
            write,
            read: BufReader::new(read),
        }
    }

    async fn send(&mut self, message: Value) {
        let mut line = serde_json::to_vec(&message).unwrap();
        line.push(b'\n');
        self.write.write_all(&line).await.unwrap();
    }

    /// Reads messages until the response to `id`, returning it and any notifications.
    async fn response(&mut self, id: i64) -> (Value, Vec<Value>) {
        let mut notes = Vec::new();
        loop {
            let mut line = String::new();
            self.read.read_line(&mut line).await.unwrap();
            let message: Value = serde_json::from_str(&line).unwrap();
            if message["id"] == json!(id) {
                return (message, notes);
            }
            notes.push(message);
        }
    }

    async fn request(&mut self, id: i64, method: &str, params: Value) -> (Value, Vec<Value>) {
        self.send(json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}))
            .await;
        self.response(id).await
    }

    /// The pre-2026 handshake most AI apps still use.
    async fn initialize(&mut self) -> Value {
        let params = json!({
            "protocolVersion": "2025-06-18",
            "capabilities": {},
            "clientInfo": {"name": "claude-ai", "version": "1.0"}
        });
        let (reply, _) = self.request(0, "initialize", params).await;
        self.send(json!({"jsonrpc": "2.0", "method": "notifications/initialized"}))
            .await;
        reply
    }
}

fn fake(mode: Fake) -> FakeApp {
    FakeApp {
        mode,
        seen: Default::default(),
        launched: Default::default(),
    }
}

#[tokio::test]
async fn older_clients_initialize_and_list_tools() {
    let data = data_folder(true);
    let mut client = Client::start(data.path(), fake(Fake::Answer)).await;
    let reply = client.initialize().await;
    assert_eq!(reply["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(reply["result"]["serverInfo"]["name"], "shrapwill");
    assert_eq!(
        reply["result"]["instructions"],
        "Use get_project_overview first."
    );
    let (tools, _) = client.request(1, "tools/list", json!({})).await;
    assert_eq!(tools["result"]["tools"][0]["name"], "get_clip");
    assert_eq!(
        tools["result"]["tools"][0]["annotations"]["readOnlyHint"],
        true
    );
    let (resources, _) = client.request(2, "resources/list", json!({})).await;
    assert_eq!(
        resources["result"]["resources"][0]["uri"],
        "shrapwill://manual/concepts"
    );
    let params = json!({"uri": "shrapwill://manual/concepts"});
    let (topic, _) = client.request(3, "resources/read", params).await;
    assert_eq!(topic["result"]["contents"][0]["text"], "Frames and tracks.");
}

#[tokio::test]
async fn new_clients_discover_without_a_handshake() {
    let data = data_folder(true);
    let mut client = Client::start(data.path(), fake(Fake::Answer)).await;
    let meta = json!({
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientCapabilities": {},
        "io.modelcontextprotocol/clientInfo": {"name": "codex", "version": "1"}
    });
    let (reply, _) = client
        .request(1, "server/discover", json!({"_meta": meta.clone()}))
        .await;
    let versions = reply["result"]["supportedVersions"].to_string();
    assert!(versions.contains("2026-07-28"), "{reply}");
    assert!(versions.contains("2025-06-18"), "{reply}");
    let (tools, _) = client
        .request(2, "tools/list", json!({"_meta": meta}))
        .await;
    assert_eq!(tools["result"]["tools"][0]["name"], "get_clip", "{tools}");
}

#[tokio::test]
async fn calls_run_in_the_app_with_progress_and_pictures() {
    let data = data_folder(true);
    let app = fake(Fake::Answer);
    let mut client = Client::start(data.path(), app.clone()).await;
    client.initialize().await;
    let params = json!({
        "name": "get_clip",
        "arguments": {"id": "c1"},
        "_meta": {"progressToken": "p1"}
    });
    let (reply, notes) = client.request(5, "tools/call", params).await;
    let result = &reply["result"];
    assert_eq!(result["isError"], false, "{reply}");
    assert_eq!(result["content"][0]["text"], "ran get_clip");
    assert_eq!(result["content"][1]["type"], "image");
    assert_eq!(result["content"][1]["mimeType"], "image/jpeg");
    let seen = app.seen.lock().unwrap().clone();
    assert_eq!(
        seen,
        vec![("Claude".into(), "get_clip".into(), json!({"id": "c1"}))]
    );
    // Progress may arrive just after the result, so it is checked only when present.
    for note in notes {
        assert_eq!(note["method"], "notifications/progress");
        assert_eq!(note["params"]["message"], "Exporting 50%");
    }
}

#[tokio::test]
async fn unknown_tools_and_a_missing_setup_are_explained() {
    let data = data_folder(true);
    let mut client = Client::start(data.path(), fake(Fake::Answer)).await;
    client.initialize().await;
    let (reply, _) = client
        .request(1, "tools/call", json!({"name": "nope", "arguments": {}}))
        .await;
    assert_eq!(reply["result"]["isError"], true);

    let off = data_folder(false);
    let mut client = Client::start(off.path(), fake(Fake::Answer)).await;
    let reply = client.initialize().await;
    assert!(reply["result"]["instructions"]
        .as_str()
        .unwrap()
        .contains("turn on \"Other AI apps\""));
    let (tools, _) = client.request(1, "tools/list", json!({})).await;
    assert_eq!(tools["result"]["tools"], json!([]));
}

#[tokio::test]
async fn a_closed_app_is_started() {
    let data = data_folder(true);
    let app = fake(Fake::Closed);
    let mut client = Client::start(data.path(), app.clone()).await;
    client.initialize().await;
    let (reply, _) = client
        .request(
            1,
            "tools/call",
            json!({"name": "get_clip", "arguments": {"id": "c1"}}),
        )
        .await;
    assert_eq!(reply["result"]["isError"], true);
    let text = reply["result"]["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("Could not start Shrapwill"), "{text}");
    assert_eq!(
        *app.launched.lock().unwrap(),
        vec!["C:/Apps/shrapwill.exe".to_string()]
    );
}

#[test]
fn app_names_are_friendly() {
    use crate::server::friendly;
    assert_eq!(friendly("claude-ai"), "Claude");
    assert_eq!(friendly("Visual Studio Code"), "VS Code");
    assert_eq!(friendly("codex-mcp-client"), "Codex");
    assert_eq!(friendly(""), "An AI app");
    assert_eq!(friendly("Zed"), "Zed");
}
