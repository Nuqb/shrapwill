//! The connection to the running Shrapwill app, starting it when it is closed.
use shrapwill_mcp_bridge::{
    read_bridge, read_message, write_message, BridgeInfo, ClientMessage, ServerMessage, PROTOCOL,
};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncWrite, BufReader, WriteHalf},
    sync::mpsc,
};
use tokio_util::sync::CancellationToken;

/// How long to wait for Shrapwill to start and turn on its connection.
const START_TIMEOUT: Duration = Duration::from_secs(90);
const RETRY: Duration = Duration::from_millis(300);
/// Windows: the pipe exists but every instance is busy.
const PIPE_BUSY: i32 = 231;

/// What Shrapwill answered.
#[derive(Debug, PartialEq)]
pub struct Answer {
    pub text: String,
    pub images: Vec<String>,
    pub is_error: bool,
}

type Pending = Arc<Mutex<HashMap<String, mpsc::UnboundedSender<ServerMessage>>>>;
type Writer = Box<dyn AsyncWrite + Send + Unpin>;

struct Link {
    writer: Arc<tokio::sync::Mutex<Writer>>,
    pending: Pending,
    alive: Arc<AtomicBool>,
}

/// Opens a connection to the app. Implemented over the real named pipe, or a fake in tests.
pub trait Connector: Send + Sync + 'static {
    type Stream: AsyncRead + AsyncWrite + Send + 'static;
    fn open(&self, pipe: &str) -> std::io::Result<Self::Stream>;
    /// Starts Shrapwill.
    fn launch(&self, program: &str) -> std::io::Result<()>;
}

pub struct PipeConnector;

impl Connector for PipeConnector {
    type Stream = tokio::net::windows::named_pipe::NamedPipeClient;

    fn open(&self, pipe: &str) -> std::io::Result<Self::Stream> {
        tokio::net::windows::named_pipe::ClientOptions::new().open(pipe)
    }

    fn launch(&self, program: &str) -> std::io::Result<()> {
        launch(program)
    }
}

/// Starts Shrapwill on its own, so closing the AI app never closes the editor.
fn launch(program: &str) -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
    let start = |flags: u32| {
        Command::new(program)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(flags)
            .spawn()
            .map(|_| ())
    };
    let flags = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP;
    // Leave the AI app's job when allowed, so the editor outlives it.
    start(flags | CREATE_BREAKAWAY_FROM_JOB).or_else(|_| start(flags))
}

pub struct App<C: Connector = PipeConnector> {
    data: PathBuf,
    connector: C,
    link: tokio::sync::Mutex<Option<Link>>,
    next: AtomicU64,
}

impl<C: Connector> App<C> {
    pub fn new(data: PathBuf, connector: C) -> Self {
        Self {
            data,
            connector,
            link: tokio::sync::Mutex::new(None),
            next: AtomicU64::new(1),
        }
    }

    /// Runs one tool in Shrapwill. `progress` receives status text while it runs.
    pub async fn call(
        &self,
        client: &str,
        tool: &str,
        input: serde_json::Value,
        progress: impl Fn(String),
        cancel: CancellationToken,
    ) -> Result<Answer, String> {
        let id = self.next.fetch_add(1, Ordering::Relaxed).to_string();
        let (sender, mut receiver) = mpsc::unbounded_channel();
        let writer = {
            let mut link = self.link.lock().await;
            if !link
                .as_ref()
                .is_some_and(|l| l.alive.load(Ordering::SeqCst))
            {
                *link = Some(self.connect(client).await?);
            }
            let link = link.as_ref().expect("connected");
            link.pending.lock().unwrap().insert(id.clone(), sender);
            link.writer.clone()
        };
        let call = ClientMessage::Call {
            id: id.clone(),
            tool: tool.into(),
            input,
        };
        if write_message(&mut *writer.lock().await, &call)
            .await
            .is_err()
        {
            return Err(CLOSED.into());
        }
        loop {
            tokio::select! {
                message = receiver.recv() => match message {
                    Some(ServerMessage::Progress { text, .. }) => progress(text),
                    Some(ServerMessage::Result { text, images, is_error, .. }) => {
                        return Ok(Answer { text, images, is_error });
                    }
                    Some(_) => {}
                    None => return Err(CLOSED.into()),
                },
                _ = cancel.cancelled() => {
                    let message = ClientMessage::Cancel { id: id.clone() };
                    let _ = write_message(&mut *writer.lock().await, &message).await;
                    return Err("Cancelled.".into());
                }
            }
        }
    }

    /// Connects, starting Shrapwill and waiting for it when it is closed.
    async fn connect(&self, client: &str) -> Result<Link, String> {
        let deadline = tokio::time::Instant::now() + START_TIMEOUT;
        let mut launched = false;
        loop {
            let Some(bridge) = read_bridge(&self.data) else {
                return Err(crate::catalog::SETUP.into());
            };
            match self.connector.open(&bridge.pipe) {
                Ok(stream) => match handshake(stream, &bridge, client).await {
                    Ok(link) => return Ok(link),
                    // A stale token from an earlier run: wait for the new file.
                    Err(Refusal::Stale) if launched => {}
                    Err(Refusal::Stale) => return Err(RESTARTED.into()),
                    Err(Refusal::Message(message)) => return Err(message),
                },
                Err(error) if error.raw_os_error() == Some(PIPE_BUSY) => {}
                Err(_) if !launched => {
                    self.connector
                        .launch(&bridge.launch)
                        .map_err(|error| format!("Could not start Shrapwill: {error}"))?;
                    launched = true;
                }
                Err(_) => {}
            }
            if tokio::time::Instant::now() >= deadline {
                return Err("Shrapwill did not finish starting. Open it, then try again.".into());
            }
            tokio::time::sleep(RETRY).await;
        }
    }
}

const CLOSED: &str = "Shrapwill closed or turned off access for other AI apps before answering.";
const RESTARTED: &str = "Shrapwill is starting up. Try again in a moment.";

enum Refusal {
    Stale,
    Message(String),
}

async fn handshake<S>(stream: S, bridge: &BridgeInfo, client: &str) -> Result<Link, Refusal>
where
    S: AsyncRead + AsyncWrite + Send + 'static,
{
    let (read, mut write) = tokio::io::split(stream);
    let mut reader = BufReader::new(read);
    let hello = ClientMessage::Hello {
        token: bridge.token.clone(),
        client: client.into(),
        protocol: PROTOCOL,
    };
    write_message(&mut write, &hello)
        .await
        .map_err(|_| Refusal::Stale)?;
    match read_message::<_, ServerMessage>(&mut reader).await {
        Ok(Some(ServerMessage::Welcome { .. })) => {}
        Ok(Some(ServerMessage::Refused { message })) if message.contains("restarted") => {
            return Err(Refusal::Stale)
        }
        Ok(Some(ServerMessage::Refused { message })) => return Err(Refusal::Message(message)),
        _ => return Err(Refusal::Stale),
    }
    let pending: Pending = Default::default();
    let alive = Arc::new(AtomicBool::new(true));
    tokio::spawn(dispatch(reader, pending.clone(), alive.clone()));
    let writer: WriteHalf<S> = write;
    Ok(Link {
        writer: Arc::new(tokio::sync::Mutex::new(Box::new(writer) as Writer)),
        pending,
        alive,
    })
}

/// Hands each message to the call it belongs to; ends every call when the app closes.
async fn dispatch<R>(mut reader: BufReader<R>, pending: Pending, alive: Arc<AtomicBool>)
where
    R: AsyncRead + Send + Unpin,
{
    while let Ok(Some(message)) = read_message::<_, ServerMessage>(&mut reader).await {
        let mut calls = pending.lock().unwrap();
        match &message {
            ServerMessage::Progress { id, .. } => {
                if let Some(call) = calls.get(id) {
                    let _ = call.send(message.clone());
                }
            }
            ServerMessage::Result { id, .. } => {
                if let Some(call) = calls.remove(id) {
                    let _ = call.send(message.clone());
                }
            }
            _ => {}
        }
    }
    alive.store(false, Ordering::SeqCst);
    pending.lock().unwrap().clear();
}
