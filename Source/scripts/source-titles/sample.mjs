// Deterministic stratified sample of importable designs for render verification.
import { createHash } from 'node:crypto';

/** Feature stratum of a dry-run report row's template. */
export function stratum(row, format) {
  const layers = row.template?.layers ?? [];
  const animated = layers.some((layer) => /^MG_/.test(layer.inAnim?.id ?? layer.outAnim?.id ?? ''));
  const features = [
    layers.some((layer) => layer.kind === 'media') ? 'media' : 'text',
    animated ? 'animated' : 'static',
    layers.some((layer) => layer.runs?.length > 1) ? 'multi-run' : 'single-run',
  ];
  return [format, ...features].join('/');
}

const order = (row) => createHash('sha256').update(row.pack).digest('hex');

/**
 * Picks `size` rows with templates, taking strata in turn so every combination present is
 * represented. `formatOf(row)` names the source format (json, xml or animation).
 */
export function sampleStrata(rows, size, formatOf) {
  const groups = new Map();
  for (const row of rows
    .filter((item) => item.template)
    .sort((a, b) => order(a).localeCompare(order(b)))) {
    const key = stratum(row, formatOf(row));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const queues = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, list]) => list);
  const picked = [];
  while (picked.length < size && queues.some((queue) => queue.length)) {
    for (const queue of queues)
      if (queue.length && picked.length < size) picked.push(queue.shift());
  }
  return picked;
}
