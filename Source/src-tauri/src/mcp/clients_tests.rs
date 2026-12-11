use super::*;

const SERVER: &str = r"C:\Program Files\Shrapwill\shrapwill-mcp.exe";

fn env(dir: &Path) -> Env {
    Env {
        home: dir.join("home"),
        appdata: dir.join("roaming"),
        localappdata: dir.join("local"),
        codex_home: None,
        path: vec![],
    }
}

fn state(env: &Env, id: &str) -> State {
    statuses(env, Some(Path::new(SERVER)))
        .into_iter()
        .find(|s| s.id == id)
        .unwrap()
        .state
}

#[test]
fn apps_that_are_not_installed_are_not_offered() {
    let dir = tempfile::tempdir().unwrap();
    let env = env(dir.path());
    for status in statuses(&env, Some(Path::new(SERVER))) {
        assert_eq!(status.state, State::NotFound, "{}", status.id);
    }
}

#[test]
fn claude_desktop_keeps_other_servers_and_comments() {
    let dir = tempfile::tempdir().unwrap();
    let env = env(dir.path());
    let config = env.appdata.join(r"Claude\claude_desktop_config.json");
    fs::create_dir_all(config.parent().unwrap()).unwrap();
    let original = "{\n  // mine\n  \"mcpServers\": {\n    \"files\": {\"command\": \"npx\", \"args\": [\"x\"]}\n  },\n  \"theme\": \"dark\"\n}\n";
    fs::write(&config, original).unwrap();
    assert_eq!(state(&env, "claude-desktop"), State::Missing);

    change(&env, "claude-desktop", Some(Path::new(SERVER))).unwrap();
    let text = fs::read_to_string(&config).unwrap();
    assert!(text.contains("// mine") && text.contains("\"files\"") && text.contains("\"theme\""));
    let value = read_jsonc(&text).unwrap().unwrap();
    assert_eq!(value["mcpServers"]["shrapwill"]["command"], SERVER);
    assert_eq!(state(&env, "claude-desktop"), State::Added);
    let backup = config.with_extension("json.shrapwill-backup");
    assert_eq!(fs::read_to_string(backup).unwrap(), original);

    // Another copy of Shrapwill shows as needing an update, and Add replaces it in place.
    assert_eq!(
        statuses(&env, Some(Path::new(r"D:\Other\shrapwill-mcp.exe")))[0].state,
        State::Outdated
    );
    change(&env, "claude-desktop", Some(Path::new(SERVER))).unwrap();
    assert_eq!(
        fs::read_to_string(&config)
            .unwrap()
            .matches("shrapwill\"")
            .count(),
        1
    );

    change(&env, "claude-desktop", None).unwrap();
    let text = fs::read_to_string(&config).unwrap();
    assert!(!text.contains("shrapwill-mcp") && text.contains("\"files\""));
}

#[test]
fn a_new_file_is_created_for_an_installed_app() {
    let dir = tempfile::tempdir().unwrap();
    let env = env(dir.path());
    fs::create_dir_all(env.home.join(".cursor")).unwrap();
    change(&env, "cursor", Some(Path::new(SERVER))).unwrap();
    let text = fs::read_to_string(env.home.join(r".cursor\mcp.json")).unwrap();
    let value: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(
        value["mcpServers"]["shrapwill"]["args"],
        serde_json::json!([])
    );
}

#[test]
fn vs_code_uses_its_own_shape() {
    let dir = tempfile::tempdir().unwrap();
    let env = env(dir.path());
    fs::create_dir_all(env.appdata.join(r"Code\User")).unwrap();
    change(&env, "vscode", Some(Path::new(SERVER))).unwrap();
    let text = fs::read_to_string(env.appdata.join(r"Code\User\mcp.json")).unwrap();
    let value: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(value["servers"]["shrapwill"]["type"], "stdio");
    assert_eq!(state(&env, "vscode"), State::Added);
}

#[test]
fn an_unreadable_file_is_left_alone() {
    let dir = tempfile::tempdir().unwrap();
    let env = env(dir.path());
    let config = env.home.join(r".codeium\windsurf\mcp_config.json");
    fs::create_dir_all(config.parent().unwrap()).unwrap();
    fs::write(&config, "{ not json").unwrap();
    assert_eq!(state(&env, "windsurf"), State::Unreadable);
    let error = change(&env, "windsurf", Some(Path::new(SERVER))).unwrap_err();
    assert!(error.contains("left unchanged"), "{error}");
    assert_eq!(fs::read_to_string(&config).unwrap(), "{ not json");
}

#[test]
fn codex_gets_a_toml_table_with_a_working_windows_path() {
    let dir = tempfile::tempdir().unwrap();
    let env = env(dir.path());
    let config = env.home.join(r".codex\config.toml");
    fs::create_dir_all(config.parent().unwrap()).unwrap();
    fs::write(
        &config,
        "# my settings\nmodel = \"gpt-5\"\n\n[mcp_servers.docs]\ncommand = \"npx\"\n",
    )
    .unwrap();
    change(&env, "codex", Some(Path::new(SERVER))).unwrap();
    let text = fs::read_to_string(&config).unwrap();
    assert!(text.contains("# my settings") && text.contains("[mcp_servers.docs]"));
    assert!(text.contains("[mcp_servers.shrapwill]"), "{text}");
    let doc: toml_edit::DocumentMut = text.parse().unwrap();
    assert_eq!(
        doc["mcp_servers"]["shrapwill"]["command"].as_str(),
        Some(SERVER)
    );
    assert_eq!(state(&env, "codex"), State::Added);
    change(&env, "codex", None).unwrap();
    let text = fs::read_to_string(&config).unwrap();
    assert!(!text.contains("shrapwill") && text.contains("[mcp_servers.docs]"));
}

#[test]
fn codex_home_moves_the_config() {
    let dir = tempfile::tempdir().unwrap();
    let mut env = env(dir.path());
    env.codex_home = Some(dir.path().join("codex-here"));
    fs::create_dir_all(dir.path().join("codex-here")).unwrap();
    change(&env, "codex", Some(Path::new(SERVER))).unwrap();
    assert!(dir.path().join(r"codex-here\config.toml").is_file());
}

#[test]
fn claude_code_without_its_command_explains_what_to_run() {
    let dir = tempfile::tempdir().unwrap();
    let env = env(dir.path());
    fs::create_dir_all(env.home.join(".claude")).unwrap();
    let error = change(&env, "claude-code", Some(Path::new(SERVER))).unwrap_err();
    assert!(
        error.contains("claude mcp add --scope user shrapwill --"),
        "{error}"
    );
}

#[test]
fn the_store_version_of_claude_desktop_is_found() {
    let dir = tempfile::tempdir().unwrap();
    let env = env(dir.path());
    let store = env
        .localappdata
        .join(r"Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\Claude");
    fs::create_dir_all(&store).unwrap();
    change(&env, "claude-desktop", Some(Path::new(SERVER))).unwrap();
    assert!(store.join("claude_desktop_config.json").is_file());
}

#[test]
fn the_snippet_is_valid_json() {
    let value: Value = serde_json::from_str(&snippet(Path::new(SERVER))).unwrap();
    assert_eq!(value["mcpServers"]["shrapwill"]["command"], SERVER);
}
