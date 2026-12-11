//! The named pipe that `shrapwill-mcp.exe` connects to.
use super::{Call, McpState, Request};
use shrapwill_mcp_bridge::{
    read_message, write_message, BridgeInfo, ClientMessage, ServerMessage, PROTOCOL,
};
use std::{path::Path, time::Duration};
use tauri::{AppHandle, Emitter, Manager};
use tokio::{
    io::{AsyncRead, AsyncWrite, BufReader},
    net::windows::named_pipe::{NamedPipeServer, ServerOptions},
    sync::{mpsc, watch},
};

/// How long a new connection has to say hello.
const HELLO_TIMEOUT: Duration = Duration::from_secs(10);

/// A pipe name unique to this data folder, so test and portable copies do not collide.
pub(super) fn pipe_name(data: &Path) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(data.to_string_lossy().to_lowercase().as_bytes());
    let short: String = digest[..8].iter().map(|b| format!("{b:02x}")).collect();
    format!(r"\\.\pipe\shrapwill-mcp-{short}")
}

/// A random token for this run of the app.
pub(super) fn new_token() -> String {
    format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    )
}

/// The program that starts Shrapwill: the launcher beside a published build, otherwise
/// this program.
/// The launcher when there is one, so updates that move the app do not break launching.
pub(super) fn launch_path() -> String {
    let exe = std::env::current_exe().unwrap_or_default();
    let launcher = shrapwill_updater::portable::root(&exe)
        .map(|root| root.join("shrapwill.exe"))
        .unwrap_or_else(|| exe.with_file_name("shrapwill.exe"));
    if launcher != exe && launcher.is_file() {
        return launcher.to_string_lossy().into();
    }
    exe.to_string_lossy().into()
}

pub(super) fn bridge_info(pipe: String, token: String, version: String) -> BridgeInfo {
    BridgeInfo {
        protocol: PROTOCOL,
        pipe,
        token,
        launch: launch_path(),
        app_version: version,
    }
}

fn create(pipe: &str, first: bool) -> std::io::Result<NamedPipeServer> {
    ServerOptions::new()
        .first_pipe_instance(first)
        .reject_remote_clients(true)
        .create(pipe)
}

/// Creates the first pipe instance. Tokio pipes register with the runtime when created,
/// and commands run outside it.
fn open(pipe: &str) -> std::io::Result<NamedPipeServer> {
    let runtime = tauri::async_runtime::handle();
    let _inside = runtime.inner().enter();
    create(pipe, true)
}

/// What every connection needs from the listener.
#[derive(Clone)]
struct Listener {
    app: AppHandle,
    token: String,
    stop: watch::Receiver<bool>,
}

/// One AI app's connection, once it has said hello.
struct Link<'a> {
    app: &'a AppHandle,
    connection: u64,
    client: String,
    out: mpsc::UnboundedSender<ServerMessage>,
}

/// Accepts connections until `stop` turns true.
pub(super) fn listen(
    app: AppHandle,
    pipe: String,
    token: String,
    mut stop: watch::Receiver<bool>,
) -> std::io::Result<()> {
    let mut server = open(&pipe)?;
    tauri::async_runtime::spawn(async move {
        let mut next = 0;
        loop {
            tokio::select! {
                connected = server.connect() => {
                    let fresh = match create(&pipe, false) {
                        Ok(fresh) => fresh,
                        Err(_) => break,
                    };
                    let client = std::mem::replace(&mut server, fresh);
                    if connected.is_ok() {
                        next += 1;
                        let listener = Listener { app: app.clone(), token: token.clone(), stop: stop.clone() };
                        tauri::async_runtime::spawn(connection(listener, client, next));
                    }
                }
                _ = stop.changed() => break,
            }
        }
    });
    Ok(())
}

/// Checks the hello; returns the AI app's name.
async fn greet<R, W>(reader: &mut R, writer: &mut W, token: &str) -> Option<String>
where
    R: tokio::io::AsyncBufRead + Unpin,
    W: AsyncWrite + Unpin,
{
    let hello = tokio::time::timeout(HELLO_TIMEOUT, read_message(reader)).await;
    let refuse = |message: &str| ServerMessage::Refused {
        message: message.into(),
    };
    match hello {
        Ok(Ok(Some(ClientMessage::Hello {
            token: given,
            client,
            protocol,
        }))) => {
            if !same(&given, token) {
                let _ = write_message(writer, &refuse("Shrapwill restarted; try again.")).await;
                return None;
            }
            if protocol != PROTOCOL {
                let message =
                    "Shrapwill and shrapwill-mcp.exe are different versions. Update Shrapwill.";
                let _ = write_message(writer, &refuse(message)).await;
                return None;
            }
            let client = client
                .chars()
                .filter(|c| !c.is_control())
                .take(60)
                .collect();
            Some(client)
        }
        _ => None,
    }
}

/// Compares tokens without stopping at the first difference.
fn same(given: &str, token: &str) -> bool {
    given.len() == token.len()
        && given
            .bytes()
            .zip(token.bytes())
            .fold(0, |diff, (a, b)| diff | (a ^ b))
            == 0
}

async fn connection<P>(listener: Listener, pipe: P, connection: u64)
where
    P: AsyncRead + AsyncWrite + Send + 'static,
{
    let Listener { app, token, stop } = listener;
    let (read, mut write) = tokio::io::split(pipe);
    let mut reader = BufReader::new(read);
    let Some(client) = greet(&mut reader, &mut write, &token).await else {
        return;
    };
    let app_version = app.package_info().version.to_string();
    if write_message(&mut write, &ServerMessage::Welcome { app_version })
        .await
        .is_err()
    {
        return;
    }
    let (out, mut outgoing) = mpsc::unbounded_channel::<ServerMessage>();
    let writer = tauri::async_runtime::spawn(async move {
        while let Some(message) = outgoing.recv().await {
            if write_message(&mut write, &message).await.is_err() {
                break;
            }
        }
    });
    let link = Link {
        app: &app,
        connection,
        client,
        out,
    };
    serve(&link, &mut reader, stop).await;
    drop(link);
    forget_connection(&app, connection);
    writer.abort();
}

/// Reads calls and cancellations until the AI app disconnects or the bridge stops.
async fn serve<R>(link: &Link<'_>, reader: &mut R, mut stop: watch::Receiver<bool>)
where
    R: tokio::io::AsyncBufRead + Unpin,
{
    loop {
        let message = tokio::select! {
            message = read_message::<_, ClientMessage>(reader) => message,
            _ = stop.changed() => return,
        };
        match message {
            Ok(Some(ClientMessage::Call { id, tool, input })) => start_call(link, id, tool, input),
            Ok(Some(ClientMessage::Cancel { id })) => cancel_call(link, id),
            Ok(Some(ClientMessage::Hello { .. })) => {}
            Ok(None) | Err(_) => return,
        }
    }
}

/// Hands a call to the interface, which answers through `mcp_reply`.
fn start_call(link: &Link<'_>, id: String, tool: String, input: serde_json::Value) {
    let request = Request {
        key: uuid::Uuid::new_v4().to_string(),
        tool,
        input,
        client: link.client.clone(),
    };
    let call = Call {
        connection: link.connection,
        id,
        out: link.out.clone(),
        request: request.clone(),
    };
    let state = link.app.state::<McpState>();
    state
        .calls
        .lock()
        .unwrap()
        .insert(request.key.clone(), call);
    let _ = link.app.emit("mcp-request", request);
}

fn cancel_call(link: &Link<'_>, id: String) {
    let state = link.app.state::<McpState>();
    let calls = state.calls.lock().unwrap();
    for (key, _) in calls
        .iter()
        .filter(|(_, call)| call.connection == link.connection && call.id == id)
    {
        let _ = link.app.emit("mcp-cancel", key);
    }
}

/// Cancels the calls of a connection that closed.
fn forget_connection(app: &AppHandle, connection: u64) {
    let state = app.state::<McpState>();
    let mut calls = state.calls.lock().unwrap();
    let keys: Vec<String> = calls
        .iter()
        .filter(|(_, call)| call.connection == connection)
        .map(|(key, _)| key.clone())
        .collect();
    for key in keys {
        calls.remove(&key);
        let _ = app.emit("mcp-cancel", key);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pipe_opens_from_a_command_thread_outside_the_runtime() {
        let pipe = pipe_name(std::path::Path::new(&new_token()));
        let first = open(&pipe).unwrap();
        // A second copy of Shrapwill on the same data folder is refused.
        assert!(open(&pipe).is_err());
        drop(first);
    }

    #[test]
    fn pipe_names_differ_per_data_folder() {
        let a = pipe_name(Path::new(
            r"C:\Users\a\AppData\Roaming\studio.cutline.editor",
        ));
        let b = pipe_name(Path::new(r"D:\portable\data"));
        assert!(a.starts_with(r"\\.\pipe\shrapwill-mcp-"));
        assert_ne!(a, b);
        assert_eq!(
            a,
            pipe_name(Path::new(
                r"c:\users\A\appdata\roaming\studio.cutline.editor"
            ))
        );
    }

    #[test]
    fn tokens_are_long_and_fresh() {
        let token = new_token();
        assert_eq!(token.len(), 64);
        assert_ne!(token, new_token());
    }

    #[test]
    fn token_comparison_needs_an_exact_match() {
        assert!(same("abc", "abc"));
        assert!(!same("abd", "abc"));
        assert!(!same("ab", "abc"));
    }

    #[tokio::test]
    async fn a_wrong_token_is_refused() {
        let mut input = Vec::new();
        let hello = ClientMessage::Hello {
            token: "wrong".into(),
            client: "Test".into(),
            protocol: PROTOCOL,
        };
        write_message(&mut input, &hello).await.unwrap();
        let mut reader = BufReader::new(input.as_slice());
        let mut output = Vec::new();
        assert_eq!(greet(&mut reader, &mut output, "right").await, None);
        let mut replies = BufReader::new(output.as_slice());
        let reply: Option<ServerMessage> = read_message(&mut replies).await.unwrap();
        assert!(matches!(reply, Some(ServerMessage::Refused { .. })));
    }

    #[tokio::test]
    async fn the_right_token_gives_the_client_name() {
        let mut input = Vec::new();
        let hello = ClientMessage::Hello {
            token: "right".into(),
            client: "Claude\u{7}".into(),
            protocol: PROTOCOL,
        };
        write_message(&mut input, &hello).await.unwrap();
        let mut reader = BufReader::new(input.as_slice());
        let mut output = Vec::new();
        let client = greet(&mut reader, &mut output, "right").await;
        assert_eq!(client.as_deref(), Some("Claude"));
    }

    #[tokio::test]
    async fn a_call_before_hello_is_refused() {
        let mut input = Vec::new();
        let call = ClientMessage::Call {
            id: "1".into(),
            tool: "x".into(),
            input: serde_json::json!({}),
        };
        write_message(&mut input, &call).await.unwrap();
        let mut reader = BufReader::new(input.as_slice());
        let mut output = Vec::new();
        assert_eq!(greet(&mut reader, &mut output, "right").await, None);
    }
}
