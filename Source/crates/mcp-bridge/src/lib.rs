//! The local link between the Shrapwill app and `shrapwill-mcp.exe`, the MCP server that
//! outside AI apps (Claude, Codex, Cursor and others) start.
//!
//! When the user turns on "Other AI apps", the app writes two files in
//! its data folder and listens on a named pipe that only accepts local connections:
//! - [`CATALOG_FILE`]: the tools, instructions and manual the MCP server offers.
//! - [`BRIDGE_FILE`]: the pipe name, a random token that changes every start, and the
//!   program to start when the app is closed.
//!
//! The MCP server reads both, sends [`ClientMessage`]s over the pipe, one JSON object per
//! line, and receives [`ServerMessage`]s. The first message must be a hello with the token.
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::{
    io,
    path::{Path, PathBuf},
};
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncWrite, AsyncWriteExt};

/// Raise when messages change in a way older programs cannot read.
pub const PROTOCOL: u32 = 1;
/// The largest message either side accepts, in bytes. Frames from `view_frames` fit easily.
pub const MAX_MESSAGE: usize = 32 * 1024 * 1024;
pub const BRIDGE_FILE: &str = "mcp-bridge.json";
pub const CATALOG_FILE: &str = "mcp-catalog.json";
/// The app's Tauri identifier, which names its data folder.
pub const IDENTIFIER: &str = "studio.cutline.editor";

/// How to reach the running app, written by the app when the bridge starts.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeInfo {
    pub protocol: u32,
    /// `\\.\pipe\...`
    pub pipe: String,
    pub token: String,
    /// The program that starts Shrapwill when it is closed.
    pub launch: String,
    pub app_version: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ClientMessage {
    /// Must come first. `client` is the AI app's name, shown to the user.
    Hello {
        token: String,
        client: String,
        protocol: u32,
    },
    Call {
        id: String,
        tool: String,
        input: Value,
    },
    Cancel {
        id: String,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ServerMessage {
    #[serde(rename_all = "camelCase")]
    Welcome {
        app_version: String,
    },
    /// The hello was refused; the connection closes after this.
    Refused {
        message: String,
    },
    Progress {
        id: String,
        text: String,
    },
    #[serde(rename_all = "camelCase")]
    Result {
        id: String,
        text: String,
        /// Base64 JPEG pictures.
        #[serde(default)]
        images: Vec<String>,
        is_error: bool,
    },
}

/// The app's data folder: `CUTLINE_HOME\data` when set (portable and test runs), otherwise
/// `%APPDATA%\studio.cutline.editor`, where Tauri keeps it.
pub fn data_dir() -> Option<PathBuf> {
    if let Some(home) = std::env::var_os("CUTLINE_HOME") {
        return Some(PathBuf::from(home).join("data"));
    }
    std::env::var_os("APPDATA").map(|appdata| PathBuf::from(appdata).join(IDENTIFIER))
}

pub fn read_bridge(data: &Path) -> Option<BridgeInfo> {
    let bytes = std::fs::read(data.join(BRIDGE_FILE)).ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Reads one message. `Ok(None)` means the other side closed the pipe.
pub async fn read_message<R, T>(reader: &mut R) -> io::Result<Option<T>>
where
    R: AsyncBufRead + Unpin,
    T: DeserializeOwned,
{
    let mut line = Vec::new();
    loop {
        let buffer = reader.fill_buf().await?;
        if buffer.is_empty() {
            return if line.is_empty() {
                Ok(None)
            } else {
                Err(io::ErrorKind::UnexpectedEof.into())
            };
        }
        let (used, done) = match buffer.iter().position(|byte| *byte == b'\n') {
            Some(end) => (end + 1, true),
            None => (buffer.len(), false),
        };
        line.extend_from_slice(&buffer[..used]);
        reader.consume(used);
        if line.len() > MAX_MESSAGE {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "message too large",
            ));
        }
        if done {
            let message = serde_json::from_slice(&line)
                .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
            return Ok(Some(message));
        }
    }
}

pub async fn write_message<W, T>(writer: &mut W, message: &T) -> io::Result<()>
where
    W: AsyncWrite + Unpin,
    T: Serialize,
{
    let mut line = serde_json::to_vec(message)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    if line.len() > MAX_MESSAGE {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "message too large",
        ));
    }
    line.push(b'\n');
    writer.write_all(&line).await?;
    writer.flush().await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::BufReader;

    #[tokio::test]
    async fn messages_round_trip_one_per_line() {
        let mut bytes = Vec::new();
        let call = ClientMessage::Call {
            id: "1".into(),
            tool: "get_clip".into(),
            input: serde_json::json!({"id": "c1"}),
        };
        write_message(&mut bytes, &call).await.unwrap();
        write_message(&mut bytes, &ClientMessage::Cancel { id: "1".into() })
            .await
            .unwrap();
        assert_eq!(bytes.iter().filter(|b| **b == b'\n').count(), 2);
        let mut reader = BufReader::with_capacity(8, bytes.as_slice());
        let first: Option<ClientMessage> = read_message(&mut reader).await.unwrap();
        assert_eq!(first, Some(call));
        let second: Option<ClientMessage> = read_message(&mut reader).await.unwrap();
        assert_eq!(second, Some(ClientMessage::Cancel { id: "1".into() }));
        let end: Option<ClientMessage> = read_message(&mut reader).await.unwrap();
        assert_eq!(end, None);
    }

    #[tokio::test]
    async fn results_use_camel_case_names() {
        let result = ServerMessage::Result {
            id: "7".into(),
            text: "ok".into(),
            images: vec![],
            is_error: false,
        };
        let text = serde_json::to_string(&result).unwrap();
        assert!(text.contains(r#""type":"result""#) && text.contains(r#""isError":false"#));
    }

    #[tokio::test]
    async fn oversized_and_cut_off_messages_are_errors() {
        let huge = vec![b'a'; MAX_MESSAGE + 10];
        let mut reader = BufReader::new(huge.as_slice());
        let result: io::Result<Option<ClientMessage>> = read_message(&mut reader).await;
        assert_eq!(result.unwrap_err().kind(), io::ErrorKind::InvalidData);
        let mut reader = BufReader::new(&b"{\"type\":\"cancel\""[..]);
        let result: io::Result<Option<ClientMessage>> = read_message(&mut reader).await;
        assert_eq!(result.unwrap_err().kind(), io::ErrorKind::UnexpectedEof);
    }

    #[test]
    fn the_data_folder_follows_cutline_home() {
        // Read-only check of the rule; the environment is not changed in tests.
        let expected = match std::env::var_os("CUTLINE_HOME") {
            Some(home) => PathBuf::from(home).join("data"),
            None => PathBuf::from(std::env::var_os("APPDATA").unwrap()).join(IDENTIFIER),
        };
        assert_eq!(data_dir().unwrap(), expected);
    }
}
