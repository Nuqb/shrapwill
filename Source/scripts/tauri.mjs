import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { prepareMcp } from './prepare-mcp.mjs';
import { publishApp } from './publish-app.mjs';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const cli = path.join(path.dirname(require.resolve('@tauri-apps/cli/package.json')), 'tauri.js');
// The app carries the server outside AI apps start; see scripts/prepare-mcp.mjs.
if (['dev', 'build'].includes(args[0])) prepareMcp();
const result = runTauri(cli, args);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
const development = args.some((arg) => ['--debug', '--help', '-h'].includes(arg));
if (args[0] === 'build' && !development) {
  const targetIndex = args.indexOf('--target');
  const target =
    targetIndex >= 0
      ? args[targetIndex + 1]
      : args.find((arg) => arg.startsWith('--target='))?.slice(9);
  const targetDirectory = path.resolve(process.env.CARGO_TARGET_DIR || 'target');
  const profileIndex = args.indexOf('--profile');
  const profile =
    profileIndex >= 0
      ? args[profileIndex + 1]
      : args.find((arg) => arg.startsWith('--profile='))?.slice(10) || 'release';
  publishApp(path.join(targetDirectory, target || '', profile, 'shrapwill.exe'));
}

function runTauri(cli, args) {
  const options = { stdio: 'inherit', windowsHide: true };
  if (process.platform !== 'win32' || !['build', 'bundle'].includes(args[0])) {
    return spawnSync(process.execPath, [cli, ...args], options);
  }
  // NSIS needs scratch space comparable to the installer payload. Keep it on
  // the build drive, which may be larger than the Windows system drive.
  const directory = path.resolve('target');
  fs.mkdirSync(directory, { recursive: true });
  const buildDrive = fs.realpathSync(directory);
  const scratch = fs.mkdtempSync(path.join(buildDrive, 'tauri-build-'));
  if (path.dirname(scratch) !== buildDrive) throw Error('Invalid Tauri scratch directory.');
  try {
    return spawnSync(process.execPath, [cli, ...args], {
      ...options,
      env: { ...process.env, TEMP: scratch, TMP: scratch },
    });
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}
