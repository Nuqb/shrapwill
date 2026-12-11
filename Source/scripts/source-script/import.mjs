// Translates scripted packs into the external content pack (never the repository).
// Resumable: packs already journalled as imported/verified are skipped.
//
//   SHRAPWILL_CONTENT_PACK=<pack> node scripts/source-script/import.mjs [--limit N]
//     [--filter <regex>] [--sources <file with one pack source per line>] [--force]
//     [--translated-only] [--concurrency N]
// With --concurrency above 1, worker processes (`--shard i/N`) translate disjoint packs and
// append their entries to journal/script-entries/<i>.jsonl; this process then merges them
// into the manifests once, so no two processes write a manifest.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  journal,
  keepIdentifiers,
  packRoot,
  readManifest,
  writeManifest,
} from '../source-pack/index.mjs';
import { scriptedPacks, shippedSources } from './catalog.mjs';
import { classifyPack, indexCache } from './dry-run.mjs';
import { loadGuidIndex } from './guid-index.mjs';
import { withoutDownload } from '../source-paths.mjs';
import { saveProbeCache } from './media.mjs';
import { recipeEntry, unavailableEntry } from './pack-entry.mjs';
import { runnable } from './coverage.mjs';
import { concurrencyOption } from './pool.mjs';

const argv = process.argv.slice(2);
const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const batchSize = 25;

function selection() {
  const filter = option('--filter') && new RegExp(option('--filter'), 'i');
  const listed =
    option('--sources') &&
    new Set(fs.readFileSync(option('--sources'), 'utf8').split(/\r?\n/).filter(Boolean));
  return (pack) => (!filter || filter.test(pack.source)) && (!listed || listed.has(pack.source));
}

/** Upserts entries by kind into their manifests, keeping other importers' entries. */
function flush(pending, root) {
  for (const [kind, entries] of pending) {
    if (!entries.length) continue;
    const stored = readManifest(kind, { root }).entries;
    const incoming = new Map(keepIdentifiers(entries, stored).map((entry) => [entry.kind, entry]));
    const kept = stored.filter((entry) => !incoming.has(entry.kind));
    writeManifest(kind, [...kept, ...incoming.values()], { root });
    entries.length = 0;
  }
}

async function importPack(pack, { index, root, translatedOnly, record }) {
  const log = journal(pack.category, { root });
  const { status, result } = classifyPack(pack, index);
  if (status !== 'translated') {
    const entry = translatedOnly ? undefined : unavailableEntry(pack, status);
    if (entry) record?.(entry);
    log.append({ pack: pack.source, status: 'failed', reason: status });
    return entry;
  }
  try {
    const entry = await recipeEntry(pack, result, { root });
    record?.(entry);
    log.append({ pack: pack.source, status: 'imported' });
    return entry;
  } catch (error) {
    const reason = error.reason ?? `import-error:${String(error.message).slice(0, 100)}`;
    const entry = translatedOnly ? undefined : unavailableEntry(pack, reason);
    if (entry) record?.(entry);
    log.append({ pack: pack.source, status: 'failed', reason });
    return entry;
  }
}

const entriesDir = (root) => path.join(root, 'journal', 'script-entries');
const manifestKinds = () =>
  new Map([
    ['effects', []],
    ['transitions', []],
    ['motions', []],
  ]);

function shardOption() {
  const value = option('--shard');
  if (!value) return undefined;
  const [index, count] = value.split('/').map(Number);
  if (!(count >= 1 && index >= 0 && index < count)) throw Error('--shard needs i/N');
  return { index, count };
}

/** Translates the selected packs (all, or one shard of them). */
async function translate({ root, shard }) {
  const index = loadGuidIndex({ cacheFile: indexCache });
  const shipped = shippedSources();
  const wanted = selection();
  const limit = Number(option('--limit') ?? Infinity);
  const pending = manifestKinds();
  const shardFile = shard && path.join(entriesDir(root), `${shard.index}.jsonl`);
  if (shardFile) fs.mkdirSync(path.dirname(shardFile), { recursive: true });
  // Worker entries must be on disk before the journal says "imported".
  const record =
    shardFile &&
    ((manifest) => (entry) =>
      fs.appendFileSync(shardFile, JSON.stringify({ manifest, entry }) + '\n'));
  const counts = {};
  let done = 0;
  let position = 0;
  for (const pack of scriptedPacks()) {
    if (done >= limit) break;
    if (pack.status || !wanted(pack)) continue;
    if (shipped.has(withoutDownload(pack.source))) continue;
    if (shard && position++ % shard.count !== shard.index) continue;
    const previous = journal(pack.category, { root }).status(pack.source);
    if (!argv.includes('--force') && (previous === 'imported' || previous === 'verified')) continue;
    const entry = await importPack(pack, {
      index,
      root,
      translatedOnly: argv.includes('--translated-only'),
      record: record?.(pack.manifest),
    });
    done++;
    const key = entry?.status === 'shader' ? 'translated' : 'unavailable';
    counts[key] = (counts[key] || 0) + 1;
    if (entry?.status === 'shader' && runnable(entry)) counts.runnable = (counts.runnable || 0) + 1;
    if (shardFile) continue;
    if (entry) pending.get(pack.manifest).push(entry);
    if (done % batchSize === 0) flush(pending, root);
  }
  if (!shardFile) flush(pending, root);
  saveProbeCache();
  return { processed: done, counts };
}

/** Moves worker entries (including ones left by an interrupted run) into the manifests. */
function mergeShardEntries(root) {
  const dir = entriesDir(root);
  if (!fs.existsSync(dir)) return 0;
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.jsonl'));
  const pending = manifestKinds();
  let merged = 0;
  for (const name of files)
    for (const line of fs.readFileSync(path.join(dir, name), 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue; // A line cut off by an interrupted worker; that pack was never journalled.
      }
      pending.get(parsed.manifest).push(parsed.entry);
      merged++;
    }
  flush(pending, root);
  for (const name of files) fs.rmSync(path.join(dir, name));
  return merged;
}

function runShard(shard, count) {
  const forwarded = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--concurrency') i++;
    else forwarded.push(argv[i]);
  }
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [import.meta.filename, ...forwarded, '--shard', `${shard}/${count}`],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code !== 0) return reject(Error(`Import worker ${shard} exited with ${code}`));
      try {
        resolve(JSON.parse(output.slice(output.lastIndexOf('\n{') + 1)));
      } catch {
        reject(Error(`Import worker ${shard} printed no summary`));
      }
    });
  });
}

async function main() {
  const root = packRoot(option('--pack'));
  const shard = shardOption();
  if (shard) {
    console.log('\n' + JSON.stringify(await translate({ root, shard })));
    return;
  }
  mergeShardEntries(root);
  const concurrency = concurrencyOption(argv);
  if (concurrency === 1) {
    console.log(JSON.stringify({ root, ...(await translate({ root })) }, null, 2));
    return;
  }
  loadGuidIndex({ cacheFile: indexCache }); // build the shared cache once, before the workers
  const settled = await Promise.allSettled(
    Array.from({ length: concurrency }, (_, shard) => runShard(shard, concurrency)),
  );
  const merged = mergeShardEntries(root);
  const counts = {};
  let processed = 0;
  for (const result of settled) {
    if (result.status === 'rejected') {
      console.error(result.reason.message);
      process.exitCode = 1;
      continue;
    }
    processed += result.value.processed;
    for (const [key, value] of Object.entries(result.value.counts))
      counts[key] = (counts[key] || 0) + value;
  }
  console.log(JSON.stringify({ root, concurrency, processed, merged, counts }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename))
  await main();
