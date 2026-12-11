import os from 'node:os';

/** Default worker count: half the logical CPUs, at most 8 (the GPU and pack disk are shared). */
export function defaultConcurrency() {
  return Math.max(1, Math.min(8, Math.floor(os.availableParallelism() / 2)));
}

/** Reads `--concurrency N` from argv, falling back to {@link defaultConcurrency}. */
export function concurrencyOption(argv) {
  const index = argv.indexOf('--concurrency');
  const value = index >= 0 ? Number(argv[index + 1]) : defaultConcurrency();
  if (!Number.isInteger(value) || value < 1) throw Error('--concurrency needs a whole number ≥ 1');
  return value;
}

/** Maps items with at most `limit` calls in flight; results keep the input order. */
export async function mapPool(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Splits items round-robin into `count` non-empty groups. */
export function shards(items, count) {
  const groups = Array.from({ length: Math.min(count, items.length) }, () => []);
  items.forEach((item, index) => groups[index % groups.length].push(item));
  return groups;
}
