// End-to-end check of the bridge for outside AI apps: starts a test copy of Shrapwill with its
// own data folder, then drives the installed shrapwill-mcp.exe the way an AI app does.
// Needs a standalone build: npm run tauri -- build --debug --no-bundle
// Usage: node scripts/mcp-smoke.mjs [path\to\shrapwill.exe]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createInterface } from 'node:readline';
import { sourceRoot } from './test-support/paths.mjs';

const targetDirectory = path.resolve(sourceRoot, process.env.CARGO_TARGET_DIR || 'target');
const executable = path.resolve(
  process.argv[2] || path.join(targetDirectory, 'debug/shrapwill.exe'),
);
if (!fs.existsSync(executable)) throw Error(`Build the app first: ${executable}`);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shrapwill-mcp-smoke-'));
const data = path.join(profile, 'data');
const env = {
  ...process.env,
  CUTLINE_HOME: profile,
  WEBVIEW2_USER_DATA_FOLDER: path.join(profile, 'webview'),
};
fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(path.join(data, 'assistant.json'), JSON.stringify({ externalApps: true }));

async function waitFor(check, what, seconds = 120) {
  for (let i = 0; i < seconds * 5; i++) {
    if (check()) return;
    await sleep(200);
  }
  throw Error(`Timed out waiting for ${what}.`);
}

/** A minimal MCP client over stdio, as an AI app runs it. */
function connect(server) {
  const child = spawn(server, [], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  const pending = new Map();
  const notifications = [];
  let next = 1;
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line);
    if (message.id !== undefined && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    } else notifications.push(message);
  });
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const request = (method, params, id = next++) =>
    new Promise((resolve) => {
      pending.set(id, resolve);
      send({ jsonrpc: '2.0', id, method, params });
    });
  return { child, send, request, notifications, nextId: () => next++ };
}

async function call(client, name, args = {}) {
  const reply = await client.request('tools/call', { name, arguments: args });
  assert.ok(reply.result, `${name}: ${JSON.stringify(reply.error)}`);
  return reply.result;
}

/** Processes the MCP server started, found by parent id so no other Shrapwill is touched. */
function launchedBy(pid) {
  const output = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid} AND Name='shrapwill.exe'" | ForEach-Object { $_.ProcessId }`,
    ],
    { encoding: 'utf8' },
  );
  return output.split(/\s+/).filter(Boolean).map(Number);
}

const app = spawn(executable, [], { env, stdio: 'ignore' });
let client;
try {
  const server = path.join(data, 'mcp/shrapwill-mcp.exe');
  await waitFor(
    () => fs.existsSync(path.join(data, 'mcp-bridge.json')) && fs.existsSync(server),
    'Shrapwill to start listening',
  );
  console.log('Shrapwill is listening; installed server found.');
  client = connect(server);

  const init = await client.request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'claude-code', version: '1.0' },
  });
  assert.equal(init.result.serverInfo.name, 'shrapwill');
  assert.match(init.result.instructions, /Shrapwill/);
  client.send({ jsonrpc: '2.0', method: 'notifications/initialized' });

  const { tools } = (await client.request('tools/list', {})).result;
  const names = tools.map((tool) => tool.name);
  assert.ok(names.includes('get_project_overview') && names.includes('add_title'));
  assert.ok(!names.includes('ask_user'), 'ask_user is chat-only');
  assert.ok(!names.includes('view_frames'), 'footage tools stay hidden without footage access');
  const exportTool = tools.find((tool) => tool.name === 'export_video');
  assert.equal(exportTool.annotations.destructiveHint, true);
  console.log(`tools/list: ${tools.length} tools.`);

  const { resources } = (await client.request('resources/list', {})).result;
  const manual = (await client.request('resources/read', { uri: resources[0].uri })).result;
  assert.ok(manual.contents[0].text.length > 100);
  console.log(`resources: ${resources.length} manual topics.`);

  const overview = await call(client, 'get_project_overview');
  assert.equal(overview.isError, false, overview.content[0].text);
  const titles = JSON.parse(
    (await call(client, 'search_catalog', { kind: 'titles' })).content[0].text,
  );
  const style = (titles.items ?? titles)[0].id;
  const added = await call(client, 'add_title', { style, text: 'Hello from MCP' });
  assert.equal(added.isError, false, added.content[0].text);
  const after = (await call(client, 'get_project_overview')).content[0].text;
  assert.match(after, /Hello from MCP/);
  console.log('add_title changed the agent draft of the open project.');

  // The change waits for the user's review, so exporting is refused before any approval.
  const early = await call(client, 'export_video', { path: path.join(profile, 'out.mp4') });
  assert.equal(early.isError, true);
  assert.match(early.content[0].text, /review/);
  console.log('export_video waits for the user to review the changes.');

  // A risky step waits for approval in Shrapwill; the AI app can still cancel it.
  const id = client.nextId();
  const exporting = client.request(
    'tools/call',
    {
      name: 'change_setting',
      arguments: { setting: 'zoom_anchor', value: 'pointer' },
      _meta: { progressToken: 'setting' },
    },
    id,
  );
  await waitFor(
    () =>
      client.notifications.some(
        (n) => n.method === 'notifications/progress' && /approve/.test(n.params.message ?? ''),
      ),
    'the approval request',
    30,
  );
  console.log('change_setting is waiting for approval in Shrapwill.');
  client.send({
    jsonrpc: '2.0',
    method: 'notifications/cancelled',
    params: { requestId: id, reason: 'smoke test' },
  });
  await Promise.race([exporting, sleep(3000)]);
  const still = await call(client, 'get_project_overview');
  assert.equal(still.isError, false, 'calls keep working after a cancelled approval');
  assert.ok(!fs.existsSync(path.join(profile, 'out.mp4')), 'nothing was exported');
  console.log('Cancelling the approval left nothing changed.');

  // A call while Shrapwill is closed starts it again.
  app.kill();
  await waitFor(() => app.exitCode !== null || app.signalCode !== null, 'Shrapwill to close', 20);
  const reopened = await call(client, 'get_project_overview');
  assert.equal(reopened.isError, false, reopened.content[0].text);
  assert.ok(launchedBy(client.child.pid).length, 'the MCP server started Shrapwill');
  console.log('A call with Shrapwill closed started it and answered.');
  console.log('MCP smoke test passed.');
} finally {
  const relaunched = client ? launchedBy(client.child.pid) : [];
  client?.child.kill();
  if (app.exitCode === null) app.kill();
  for (const pid of relaunched) {
    try {
      process.kill(pid);
    } catch {
      /* Already closed. */
    }
  }
  await sleep(1000);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
