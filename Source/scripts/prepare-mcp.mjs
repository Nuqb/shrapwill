// Builds shrapwill-mcp.exe, the server outside AI apps start, into target/mcp-server, where
// src-tauri/build.rs embeds it in the app. See docs/architecture.md (Local AI apps bridge).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function prepareMcp() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const build = spawnSync('cargo', ['build', '--release', '-p', 'shrapwill-mcp'], {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (build.error) throw build.error;
  if (build.status !== 0) throw Error('Could not build shrapwill-mcp.');
  const targetDirectory = path.resolve(root, process.env.CARGO_TARGET_DIR || 'target');
  const built = path.join(targetDirectory, 'release/shrapwill-mcp.exe');
  const destination = path.join(root, 'target/mcp-server/shrapwill-mcp.exe');
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  // Only copy a changed file, so cargo does not rebuild the app for nothing.
  const same =
    fs.existsSync(destination) && fs.readFileSync(destination).equals(fs.readFileSync(built));
  if (!same) fs.copyFileSync(built, destination);
  return destination;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`Prepared ${prepareMcp()}`);
}
