//! Adds Shrapwill to outside AI apps' MCP settings, when the user clicks Add.
//!
//! Only a single `shrapwill` entry is ever written or removed; everything else in those
//! files, comments and formatting included, is kept. The original file is copied to
//! `<file>.shrapwill-backup` before the first change, and a file that cannot be read is
//! never touched: the user gets a config to paste instead.
use cutline_core::model::atomic_write;
use jsonc_parser::{cst::CstInputValue, cst::CstRootNode, ParseOptions};
use serde::Serialize;
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
};

pub(crate) const NAME: &str = "shrapwill";
const BACKUP: &str = "shrapwill-backup";

/// Where to look for each AI app. Taken from the environment, or set in tests.
#[derive(Clone, Default)]
pub(crate) struct Env {
    pub home: PathBuf,
    pub appdata: PathBuf,
    pub localappdata: PathBuf,
    pub codex_home: Option<PathBuf>,
    pub path: Vec<PathBuf>,
}

impl Env {
    pub(crate) fn current() -> Self {
        let var = |name: &str| {
            std::env::var_os(name)
                .map(PathBuf::from)
                .unwrap_or_default()
        };
        Self {
            home: var("USERPROFILE"),
            appdata: var("APPDATA"),
            localappdata: var("LOCALAPPDATA"),
            codex_home: std::env::var_os("CODEX_HOME").map(PathBuf::from),
            path: std::env::var_os("PATH")
                .map(|path| std::env::split_paths(&path).collect())
                .unwrap_or_default(),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Format {
    /// `{"mcpServers": {"shrapwill": {"command", "args"}}}`
    McpServers,
    /// VS Code: `{"servers": {"shrapwill": {"type": "stdio", "command", "args"}}}`
    Servers,
    /// Codex: `[mcp_servers.shrapwill]` in config.toml.
    Toml,
    /// Claude Code: its own `claude mcp` command, which owns ~/.claude.json.
    ClaudeCli,
}

struct Target {
    id: &'static str,
    name: &'static str,
    format: Format,
    /// The app is installed when this folder exists.
    marker: PathBuf,
    file: PathBuf,
    restart: &'static str,
}

/// Claude Desktop from the Microsoft Store keeps its settings inside its package folder.
fn claude_desktop_dir(env: &Env) -> PathBuf {
    let packages = env.localappdata.join("Packages");
    let store = fs::read_dir(&packages).ok().and_then(|entries| {
        entries
            .flatten()
            .map(|entry| entry.path())
            .find(|path| {
                path.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("Claude_"))
            })
            .map(|package| package.join(r"LocalCache\Roaming\Claude"))
            .filter(|dir| dir.is_dir())
    });
    store.unwrap_or_else(|| env.appdata.join("Claude"))
}

fn targets(env: &Env) -> Vec<Target> {
    let claude = claude_desktop_dir(env);
    let codex = env
        .codex_home
        .clone()
        .unwrap_or_else(|| env.home.join(".codex"));
    let windsurf = env.home.join(r".codeium\windsurf");
    let vscode = env.appdata.join(r"Code\User");
    vec![
        Target {
            id: "claude-desktop",
            name: "Claude Desktop",
            format: Format::McpServers,
            file: claude.join("claude_desktop_config.json"),
            marker: claude,
            restart: "Quit Claude Desktop from the tray and open it again.",
        },
        Target {
            id: "claude-code",
            name: "Claude Code",
            format: Format::ClaudeCli,
            file: env.home.join(".claude.json"),
            marker: env.home.join(".claude"),
            restart: "Start a new Claude Code session; /mcp lists Shrapwill.",
        },
        Target {
            id: "cursor",
            name: "Cursor",
            format: Format::McpServers,
            file: env.home.join(r".cursor\mcp.json"),
            marker: env.home.join(".cursor"),
            restart: "Restart Cursor, then turn Shrapwill on under Settings > MCP if asked.",
        },
        Target {
            id: "codex",
            name: "Codex",
            format: Format::Toml,
            file: codex.join("config.toml"),
            marker: codex,
            restart: "Start a new Codex session (CLI, IDE extension or app).",
        },
        Target {
            id: "vscode",
            name: "VS Code (Copilot)",
            format: Format::Servers,
            file: vscode.join("mcp.json"),
            marker: vscode,
            restart: "In VS Code, run MCP: List Servers and start Shrapwill.",
        },
        Target {
            id: "windsurf",
            name: "Windsurf",
            format: Format::McpServers,
            file: windsurf.join("mcp_config.json"),
            marker: windsurf,
            restart: "Refresh the MCP servers in Windsurf's Cascade panel.",
        },
    ]
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum State {
    /// The app is not installed.
    NotFound,
    /// Installed; Shrapwill is not added yet.
    Missing,
    Added,
    /// Added, but pointing at another copy of shrapwill-mcp.exe.
    Outdated,
    /// The settings file could not be read, so it is left alone.
    Unreadable,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClientStatus {
    id: &'static str,
    name: &'static str,
    state: State,
    file: String,
    problem: Option<String>,
    restart: &'static str,
}

fn entry(format: Format, server: &Path) -> CstInputValue {
    let command = server.to_string_lossy().to_string();
    let mut fields = Vec::new();
    if format == Format::Servers {
        fields.push(("type".to_string(), CstInputValue::String("stdio".into())));
    }
    fields.push(("command".into(), CstInputValue::String(command)));
    fields.push(("args".into(), CstInputValue::Array(vec![])));
    CstInputValue::Object(fields)
}

fn servers_key(format: Format) -> &'static str {
    if format == Format::Servers {
        "servers"
    } else {
        "mcpServers"
    }
}

/// Reads JSON that may hold comments and trailing commas, as VS Code's files do.
pub(crate) fn read_jsonc(text: &str) -> Result<Option<Value>, jsonc_parser::errors::ParseError> {
    let root = CstRootNode::parse(text, &ParseOptions::default())?;
    Ok(root.value().and_then(|value| value.to_serde_value()))
}

fn unreadable(file: &Path, error: impl std::fmt::Display) -> String {
    format!("{} could not be read ({error}), so it was left unchanged. Copy the config below into it instead.", file.display())
}

/// The command Shrapwill's entry runs, if there is one.
fn current_command(target: &Target) -> Result<Option<String>, String> {
    let Ok(text) = fs::read_to_string(&target.file) else {
        return Ok(None);
    };
    if target.format == Format::Toml {
        let doc: toml_edit::DocumentMut = text.parse().map_err(|e| unreadable(&target.file, e))?;
        let command = doc
            .get("mcp_servers")
            .and_then(|servers| servers.get(NAME))
            .and_then(|server| server.get("command"))
            .and_then(|command| command.as_str())
            .map(String::from);
        return Ok(command);
    }
    let value = read_jsonc(&text).map_err(|e| unreadable(&target.file, e))?;
    let key = servers_key(target.format);
    let server = value
        .as_ref()
        .and_then(|v| v.get(key))
        .and_then(|s| s.get(NAME));
    Ok(server.map(|server| {
        server
            .get("command")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    }))
}

fn status(target: &Target, server: Option<&Path>) -> ClientStatus {
    let mut problem = None;
    let state = if !target.marker.is_dir() && !target.file.is_file() {
        State::NotFound
    } else {
        match current_command(target) {
            Err(error) => {
                problem = Some(error);
                State::Unreadable
            }
            Ok(None) => State::Missing,
            Ok(Some(command)) if server.is_some_and(|s| same_path(&command, s)) => State::Added,
            Ok(Some(_)) => State::Outdated,
        }
    };
    ClientStatus {
        id: target.id,
        name: target.name,
        state,
        file: target.file.to_string_lossy().into(),
        problem,
        restart: target.restart,
    }
}

fn same_path(command: &str, server: &Path) -> bool {
    command.eq_ignore_ascii_case(&server.to_string_lossy())
}

pub(crate) fn statuses(env: &Env, server: Option<&Path>) -> Vec<ClientStatus> {
    targets(env).iter().map(|t| status(t, server)).collect()
}

fn find(env: &Env, id: &str) -> Result<Target, String> {
    targets(env)
        .into_iter()
        .find(|target| target.id == id)
        .ok_or_else(|| "Unknown AI app.".into())
}

/// Copies the original once, so the user can always go back.
fn back_up(file: &Path) -> Result<(), String> {
    let backup = file.with_extension(match file.extension() {
        Some(ext) => format!("{}.{BACKUP}", ext.to_string_lossy()),
        None => BACKUP.into(),
    });
    if file.is_file() && !backup.exists() {
        fs::copy(file, &backup)
            .map_err(|e| format!("Could not back up {}: {e}", file.display()))?;
    }
    Ok(())
}

fn write(file: &Path, text: &str) -> Result<(), String> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    back_up(file)?;
    atomic_write(file, text.as_bytes())
}

fn edit_json(target: &Target, server: Option<&Path>) -> Result<(), String> {
    let text = fs::read_to_string(&target.file).unwrap_or_else(|_| "{}\n".into());
    let text = if text.trim().is_empty() {
        "{}\n".into()
    } else {
        text
    };
    let root = CstRootNode::parse(&text, &ParseOptions::default())
        .map_err(|e| unreadable(&target.file, e))?;
    let object = root
        .object_value()
        .or_else(|| (root.value().is_none()).then(|| root.object_value_or_set()))
        .ok_or_else(|| unreadable(&target.file, "it is not a JSON object"))?;
    let key = servers_key(target.format);
    match server {
        Some(server) => {
            let servers = object
                .object_value_or_create(key)
                .ok_or_else(|| unreadable(&target.file, format!("\"{key}\" is not an object")))?;
            let value = entry(target.format, server);
            match servers.get(NAME) {
                Some(existing) => existing.set_value(value),
                None => {
                    servers.append(NAME, value);
                }
            }
        }
        None => {
            let Some(existing) = object.object_value(key).and_then(|s| s.get(NAME)) else {
                return Ok(());
            };
            existing.remove();
        }
    }
    write(&target.file, &root.to_string())
}

fn edit_toml(target: &Target, server: Option<&Path>) -> Result<(), String> {
    use toml_edit::{value, Array, DocumentMut, Item, Table};
    let text = fs::read_to_string(&target.file).unwrap_or_default();
    let mut doc: DocumentMut = text.parse().map_err(|e| unreadable(&target.file, e))?;
    match server {
        Some(server) => {
            if !doc.contains_key("mcp_servers") {
                let mut servers = Table::new();
                servers.set_implicit(true);
                doc.insert("mcp_servers", Item::Table(servers));
            }
            let servers = doc["mcp_servers"]
                .as_table_mut()
                .ok_or_else(|| unreadable(&target.file, "mcp_servers is not a table"))?;
            let mut table = Table::new();
            table.insert("command", value(server.to_string_lossy().to_string()));
            table.insert("args", value(Array::new()));
            servers.insert(NAME, Item::Table(table));
        }
        None => {
            let removed = doc
                .get_mut("mcp_servers")
                .and_then(Item::as_table_mut)
                .and_then(|servers| servers.remove(NAME));
            if removed.is_none() {
                return Ok(());
            }
        }
    }
    write(&target.file, &doc.to_string())
}

/// Finds Claude Code's command on PATH.
fn claude_cli(env: &Env) -> Option<PathBuf> {
    env.path.iter().find_map(|dir| {
        ["claude.exe", "claude.cmd"]
            .iter()
            .map(|name| dir.join(name))
            .find(|path| path.is_file())
    })
}

/// The command a user can run themselves to add Shrapwill to Claude Code.
pub(crate) fn claude_command(server: &Path) -> String {
    format!(
        "claude mcp add --scope user {NAME} -- \"{}\"",
        server.display()
    )
}

fn run_claude(env: &Env, args: &[&str]) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let cli = claude_cli(env).ok_or("NO_CLI")?;
    let output = std::process::Command::new(cli)
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&output.stdout).to_string()
        + &String::from_utf8_lossy(&output.stderr);
    if output.status.success() {
        Ok(text)
    } else {
        Err(text.trim().chars().take(300).collect())
    }
}

fn edit_claude_code(env: &Env, server: Option<&Path>) -> Result<(), String> {
    let no_cli = |server: &Path| {
        format!(
            "Claude Code's claude command was not found. Run this in a terminal instead:\n{}",
            claude_command(server)
        )
    };
    // Ignore "not found" when replacing or removing an entry.
    let removed = run_claude(env, &["mcp", "remove", "--scope", "user", NAME]);
    let Some(server) = server else {
        return match removed {
            Err(error) if error == "NO_CLI" => {
                Err(format!("Claude Code's claude command was not found. Run this in a terminal instead:\nclaude mcp remove --scope user {NAME}"))
            }
            _ => Ok(()),
        };
    };
    let path = server.to_string_lossy().to_string();
    match run_claude(env, &["mcp", "add", "--scope", "user", NAME, "--", &path]) {
        Ok(_) => Ok(()),
        Err(error) if error == "NO_CLI" => Err(no_cli(server)),
        Err(error) => Err(format!("Claude Code could not add Shrapwill: {error}")),
    }
}

/// Adds (with `server`) or removes (`None`) Shrapwill for one AI app.
pub(crate) fn change(env: &Env, id: &str, server: Option<&Path>) -> Result<(), String> {
    let target = find(env, id)?;
    match target.format {
        Format::ClaudeCli => edit_claude_code(env, server),
        Format::Toml => edit_toml(&target, server),
        Format::McpServers | Format::Servers => edit_json(&target, server),
    }
}

/// A config any MCP app accepts, for apps not listed or files Shrapwill could not edit.
pub(crate) fn snippet(server: &Path) -> String {
    let config = serde_json::json!({
        "mcpServers": { NAME: { "command": server.to_string_lossy(), "args": [] } }
    });
    serde_json::to_string_pretty(&config).unwrap_or_default()
}

#[cfg(test)]
#[path = "clients_tests.rs"]
mod tests;
