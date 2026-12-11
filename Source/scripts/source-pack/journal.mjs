// Per-category import journal: <root>/journal/<category>.jsonl, one record per line.
import fs from 'node:fs';
import path from 'node:path';
import { packRoot } from './store.mjs';

export const journalStatuses = Object.freeze(['imported', 'verified', 'failed']);
const categoryPattern = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,127}$/;

function readRecords(file) {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return []; // A torn final line from an interrupted run is ignored.
      }
    });
}

/**
 * Opens the journal for one category. `status(pack)` is the latest recorded
 * status; `has(pack, status?)` checks for any (or a specific latest) status.
 */
export function journal(category, { root } = {}) {
  if (!categoryPattern.test(category) || category.includes('..'))
    throw Error(`Invalid journal category: ${category}`);
  const file = path.join(packRoot(root), 'journal', `${category}.jsonl`);
  const latest = () => {
    const statuses = new Map();
    for (const record of readRecords(file)) statuses.set(record.pack, record.status);
    return statuses;
  };
  return {
    file,
    append({ pack, status, reason }) {
      if (typeof pack !== 'string' || !pack) throw Error('Journal records need a pack name');
      if (!journalStatuses.includes(status)) throw Error(`Invalid journal status: ${status}`);
      const record = { pack, status, ...(reason ? { reason: String(reason) } : {}) };
      record.at = new Date().toISOString();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, JSON.stringify(record) + '\n');
      return record;
    },
    status: (pack) => latest().get(pack),
    has(pack, status) {
      const current = latest().get(pack);
      return status ? current === status : current !== undefined;
    },
    entries: () => readRecords(file),
  };
}
