# Henry, the AI agent

Henry, the AI agent, is an optional chat panel that edits the open project on the user's
behalf. It is off until the user turns it on in **Settings > Henry**, chooses a
provider and model, and supplies an API key. This document explains how it is built
and what a contributor must do so the agent keeps up with new features.

## Where things live

| Part                   | Location                                                                                                                                        | Responsibility                                                                                                                                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Provider calls         | `src-tauri/src/assistant/`                                                                                                                      | Settings (`assistant.json`), keys, streaming requests to Anthropic, OpenAI (Responses API), a compatible server (Chat Completions), and Gemini. Translates between their formats and one provider-neutral `wire` format. |
| Edit and property docs | `crates/core/src/model/agent/`                                                                                                                  | Descriptions of every `Edit` variant and clip property, served by `assistant_reference`; property patches (`edit_properties_patch`).                                                                                     |
| Service boundary       | `src/services/desktop/assistant.ts`                                                                                                             | The only frontend entry point to the commands above.                                                                                                                                                                     |
| Settings page          | `src/features/settings/AgentSettings.tsx` and neighbours, `useAgentSettings.ts`                                                                 | Cards for the built-in agent (provider, model, key), other AI apps, and shared permissions.                                                                                                                              |
| Capabilities (tools)   | `src/features/assistant/capabilities/`                                                                                                          | One module per domain. Each capability is a name, description, input schema, risk (`safe` or `confirm`), and `run`.                                                                                                      |
| Coverage maps          | `src/features/assistant/coverage.ts`, `coverage.test.ts`                                                                                        | Typed lists that say how the agent reaches every action, editor action, settings page and desktop command.                                                                                                               |
| Manual                 | `docs/assistant/*.md`                                                                                                                           | What the model reads to learn Shrapwill's concepts and recipes. Bundled into the app.                                                                                                                                    |
| Loop                   | `src/features/assistant/loop/`                                                                                                                  | `runAgent` (pure, tested with a fake provider) and the system prompt.                                                                                                                                                    |
| Panel                  | `src/features/assistant/AssistantPanel.tsx` and neighbours, `useAssistant.ts`                                                                   | Chat, approvals, questions, Stop, and what the user did with the agent's changes.                                                                                                                                        |
| Draft and review       | `crates/core/src/model/merge/`, `src-tauri/src/commands/agent_draft.rs`, `src/services/desktop/agentDraft.ts`, `src/features/assistant/review/` | The agent's draft copy, the three-way merge, and the review bar, review mode and highlights. See "Draft and review" below.                                                                                               |
| Outside AI apps (MCP)  | `src/features/assistant/external/`, `src-tauri/src/mcp/`, `crates/mcp`                                                                          | The same tools for Claude, Codex, Cursor and other MCP apps. See "Outside AI apps" below.                                                                                                                                |

## Request flow

1. The user sends a message. `useAssistant` starts or continues the agent's draft
   (`agent_draft_begin`), sets the agent's selection and playhead from the user's,
   adds a note of the draft's state and of what happened to earlier changes
   (accepted, discarded, or dropped because the user changed the same thing), and
   calls `runAgent`.
2. `runAgent` streams the reply through `assistant_send`.
3. Each tool call is checked (known tool, valid JSON, required fields), then run.
   `confirm` capabilities wait for the user's approval while **Ask before risky
   actions** is on. Results go back to the model, capped at 60,000 characters.
4. The loop stops when the model finishes, on Stop, at the step limit, or on an
   error. Its changes stay in the draft for the user to review.

## Draft and review

The agent never edits the user's project. Tools pass `workspace: 'draft'` to the
desktop commands they use, which then act on `Session.draft` (its own `Editor`, undo
history and sync stream, published as `agent-draft-changed`). The draft keeps the
project it started from (`base`). The agent keeps its own selection and playhead
(`AgentView`); `run_action` runs the keyboard commands as explicit draft edits
(`capabilities/draftActions.ts`); `view_frames` draws the draft off screen.

`model::merge::merge(base, agent, user)` compares the three projects clip by clip
(linked clips as one group), track by track, media by media and setting by setting.
A change only the agent made is taken; anything the user also changed or deleted keeps
the user's version and becomes a `Skip`; agent clips that would overlap the user's are
skipped too. It returns the merged project and the list of the agent's changes
(`AgentChanges`) used for the highlights.

- `agent_draft_begin` creates the draft, or rebases it onto the user's project when
  that changed, reporting skips.
- `agent_draft_review` returns the merged proposal and its render plan without changing
  anything. While reviewing, `useEditorController` shows that proposal, the frontend
  refuses project changes (`setReviewing` in the desktop client) and the inspector is
  read-only.
- `agent_draft_accept` merges against the user's current project and commits it as
  one undo step. `agent_draft_discard` drops the draft. Opening, creating or recovering
  a project drops it too, after asking.
- File tools (save, export, open, new) refuse while the draft has changes, so the
  agent never saves or exports work the user has not seen.

The draft is not autosaved; it is lost if Shrapwill closes.

## Outside AI apps

With **Other AI apps** on, MCP clients get the same capabilities.
`external/catalog.ts` builds their tool list from `availableCapabilities`, so a new
capability reaches them with no extra work and the coverage checks guard both. Two
optional capability fields matter here:

- `reads: true` marks a tool that only reads. Outside apps see it as read-only;
  `risk: 'confirm'` tools are marked destructive.
- `chatOnly` (a reason) keeps a tool out of outside apps. Only `ask_user` uses it,
  because those apps ask the user in their own chat.

`external/McpHost.tsx` runs each call through `executeTool` in the agent's draft
(one draft per app, continued across calls until the user reviews it), shows
approvals as "Claude wants to: …" in Shrapwill, and refuses calls while the chat is
working (and the chat refuses while an outside call runs). Footage access and
**Ask before risky actions** apply to both. See "Local AI apps bridge" in
[architecture.md](architecture.md) for the pipe, token and packaging.

## Reviewing the chat panel

`scripts/assistant-ui.html` runs the real loop, tools and panel against a scripted model,
with no network, keys or project files. Open it from the dev server
(`/scripts/assistant-ui.html`) to see streaming, steps, a question, an approval and the
final reply. Add `?mode=error` for a provider error, `?mode=off` for the switched-off
panel, `?mode=external` for an outside AI app editing with its approval dialog, and
`?speed=0.5` to run faster. Check it after changing the panel.

`scripts/agent-settings-ui.html` shows **Settings > Henry** with generated providers,
keys and AI apps (`?mode=fresh` starts with everything off).

`node scripts/mcp-smoke.mjs` checks the bridge for outside AI apps end to end. It starts
a test copy of Shrapwill with its own data folder (build one with
`npm run tauri -- build --debug --no-bundle`), then drives the installed
`shrapwill-mcp.exe` the way an AI app does: lists tools and manual topics, adds a
title, cancels an export waiting for approval, and checks that a call starts
Shrapwill again after it closes.

## Privacy and keys

- API keys are stored in Windows Credential Manager under "Shrapwill assistant". The
  agent can also reuse the captions service key or read `ANTHROPIC_API_KEY`,
  `OPENAI_API_KEY`, `GEMINI_API_KEY` or `GOOGLE_API_KEY`. Keys never reach the
  webview, settings files, projects or logs; errors are redacted.
- The project summary sends file names, not folder paths.
- Pictures (`view_frames`) and fresh transcripts (`get_transcript`) are sent only when
  **See and hear footage** is on. The desktop layer refuses requests that
  carry pictures while it is off, and earlier pictures are removed from the
  conversation when it is turned off.
- The agent cannot change its own settings or keys.

## Keeping the agent current

Every user-facing feature must be reachable by the agent and described in its manual.
The checks below fail when something new is not:

- `coverage.ts` uses `Record<ActionId, …>`, `Record<keyof EditorActions, …>` and
  `Record<SettingsCategory, …>`, so TypeScript fails when a new action, editor
  action or settings page has no entry.
- `coverage.test.ts` checks that `commandCoverage` lists exactly the commands in
  `src-tauri/src/main.rs`, that each entry names a real tool or gives a reason, that
  every tool is described and named in a manual topic.
- The Rust tests in `crates/core/src/model/agent/tests.rs` check that every `Edit`
  variant and every clip property has a description, and that `docs/assistant/editing.md`
  names every variant or the tool that replaces it.

### Checklist for a new feature

1. If it changes the project, add or extend an `Edit` variant and describe it in
   `edit_docs.rs` (and new properties in `property_docs.rs`). The agent can then use it
   through `apply_edits` or `update_clip_properties`.
2. If it needs more than an edit (a file dialog, a background job, a library item),
   add a capability in the matching `capabilities/` module, or extend an existing one.
   Mark it `confirm` if it saves, exports, opens or closes projects, or changes settings.
3. Add the new action, editor action, settings page or desktop command to
   `coverage.ts`, naming the tool or giving a reason it is not for the agent.
4. Describe how to use it in the right `docs/assistant/` topic, including units,
   limits and a short example. Add a recipe to `workflows.md` for multi-step tasks and
   a line to `limits.md` for anything the agent cannot do.
5. Run `npx vitest run src/features/assistant` and
   `cargo test -p cutline-core --lib agent`.
