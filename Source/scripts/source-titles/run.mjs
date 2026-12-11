// Batch import over downloaded folders: resumable through the pack journal, with manifests
// flushed before the matching journal records so an interrupted run never loses entries.
import fs from 'node:fs';
import path from 'node:path';
import { journal, readManifest } from '../source-pack/index.mjs';
import { upsertFonts, upsertTitles } from './manifest.mjs';
import { importPack, packKinds } from './pack.mjs';

const FLUSH_EVERY = 25;
const JOURNALS = { title: 'titles', animation: 'text-animations' };

/** Folders to import for a kind, optionally filtered by folder name. */
export function packFolders(downloads, kind, names) {
  const base = path.join(downloads, packKinds[kind].folder);
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base, { withFileTypes: true })
    .filter((item) => item.isDirectory() && (!names || names.has(item.name)))
    .map((item) => path.join(base, item.name))
    .sort();
}

function flush(batch, options) {
  if (!batch.length || options.dryRun) return;
  const entries = batch.filter((item) => item.result).map((item) => item.result.entry);
  upsertTitles(entries, options);
  upsertFonts(
    batch.flatMap((item) => item.result?.fonts ?? []),
    options,
  );
  for (const item of batch) {
    const status = item.result ? 'imported' : 'failed';
    const reason = item.result ? item.result.support.status : item.error;
    item.journal.append({ pack: path.basename(item.directory), status, reason });
  }
  batch.length = 0;
}

async function importOne(directory, kind, options) {
  try {
    return { result: { ...(await importPack(directory, { ...options, kind })), kind } };
  } catch (error) {
    return { error: String(error.message).split('\n')[0] };
  }
}

/** Comparable form of a support record (manifests store keys sorted). */
const supportKey = (support) =>
  JSON.stringify(
    support
      ? [support.status, support.reasons, support.ignoredEffects, support.unsupportedAnimations]
      : null,
  );

/** Stored support of every manifest entry by source folder (`title/<folder>`). */
function storedSupport(options) {
  const entries = readManifest('titles', { root: options.root }).entries ?? [];
  return new Map(entries.map((entry) => [entry.source, supportKey(entry.support)]));
}

/**
 * Whether converting the folder again (without storing anything) reports a different support
 * than its manifest entry, for example after the renderer learned to draw what it lacked.
 */
async function supportChanged(directory, kind, options, stored) {
  const { result } = await importOne(directory, kind, { ...options, dryRun: true });
  const entry = result?.entry;
  return !entry || stored.get(entry.source) !== supportKey(entry.support);
}

/** Whether a journaled folder is skipped: always, unless forced or its support changed. */
async function skipJournaled(directory, kind, { log, options, stored }) {
  if (!log?.has(path.basename(directory)) || options.force) return false;
  return !stored || !(await supportChanged(directory, kind, options, stored));
}

/**
 * Imports folders of one kind. Options: {root, dryRun, tools, force, forceChanged, limit,
 * names, onResult}. `forceChanged` re-imports journaled folders whose support would change.
 * Returns results ({pack, kind, entry, support}) for every processed folder.
 */
export async function runKind(downloads, kind, options) {
  const log = options.dryRun ? undefined : journal(JOURNALS[kind], options);
  const stored = log && options.forceChanged ? storedSupport(options) : undefined;
  const results = [];
  const batch = [];
  for (const directory of packFolders(downloads, kind, options.names)) {
    if (options.limit && results.length >= options.limit) break;
    if (await skipJournaled(directory, kind, { log, options, stored })) continue;
    const { result, error } = await importOne(directory, kind, options);
    if (result) results.push(result);
    options.onResult?.(result ?? { pack: path.basename(directory), kind, error });
    batch.push({ directory, result, error, journal: log });
    if (batch.length >= FLUSH_EVERY) flush(batch, options);
  }
  flush(batch, options);
  return results;
}
