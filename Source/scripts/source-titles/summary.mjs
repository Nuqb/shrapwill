// Aggregates import results into counts, most frequent gaps, and the sanitized inventory.
import fs from 'node:fs';
import { downloadFolder } from '../source-paths.mjs';

// Some packs carry the download folder's name; the checked-in inventory leaves it out.
const neutral = (text) => text.replace(new RegExp(`${downloadFolder}[ _]`, 'g'), '');

const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
const top = (map, limit) =>
  Object.fromEntries(
    [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit),
  );

export function summarize(results, { limit = 25 } = {}) {
  const statuses = {};
  const effects = new Map();
  const animations = new Map();
  const reasons = new Map();
  for (const result of results) {
    const key = `${result.kind}:${result.support.status}`;
    statuses[key] = (statuses[key] ?? 0) + 1;
    result.support.ignoredEffects.forEach((id) =>
      bump(effects, `${id} (${result.effectNames?.[id] ?? '?'})`),
    );
    result.support.unsupportedAnimations.forEach((name) => bump(animations, name));
    // Group parameterized reasons (font names, media files) under their first words.
    result.support.reasons.forEach((reason) => bump(reasons, reason.replace(/:.*$/, '')));
  }
  return {
    total: results.length,
    statuses,
    topIgnoredEffects: top(effects, limit),
    topUnsupportedAnimations: top(animations, limit),
    topReasons: top(reasons, limit),
  };
}

function record(result) {
  const entry = result.entry ?? {};
  return {
    type: result.kind === 'animation' ? 'resTextAnimation' : 'title',
    name: neutral(entry.name ?? result.pack),
    category: entry.category?.path.join(' > '),
    source: neutral(entry.source),
    status: result.support.status,
    reasons: result.support.reasons,
  };
}

/** Rewrites the inventory's design records; installed text-style records are kept. */
export function writeInventory(file, results, summary) {
  const previous = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : { records: [] };
  const styles = (previous.records ?? []).filter((item) => item.type === 'text-style');
  const designs = results.map(record).sort((a, b) => a.source.localeCompare(b.source));
  const { topIgnoredEffects, topUnsupportedAnimations, ...counts } = summary;
  const inventory = {
    summary: counts,
    topIgnoredEffects,
    topUnsupportedAnimations,
    records: [...styles, ...designs],
  };
  fs.writeFileSync(file, JSON.stringify(inventory, null, 2) + '\n');
}
