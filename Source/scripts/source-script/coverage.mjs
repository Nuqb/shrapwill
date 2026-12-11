// Runtime features the preview and export hosts implement (shared with the app through
// src/features/preview/ported/runtime-features.json) and coverage summaries against them.
import fs from 'node:fs';
import { sourceRoot } from '../test-support/paths.mjs';
import path from 'node:path';

export const runtimeFeatures = new Set(
  JSON.parse(
    fs.readFileSync(
      path.join(sourceRoot, 'src/features/preview/ported/runtime-features.json'),
      'utf8',
    ),
  ),
);

/** Features in `needs` that neither host implements yet. */
export const missingFeatures = (needs = []) =>
  needs.filter((feature) => !runtimeFeatures.has(feature));

/** True when a manifest entry (or a list of needs) only requires implemented features. */
export const runnable = (entry) =>
  missingFeatures(Array.isArray(entry) ? entry : entry.requires).length === 0;

/** Counts translated rows that run as-is and the features the others still need. */
export function runtimeCoverage(rows) {
  const translated = rows.filter((row) => row.status === 'translated');
  const pending = {};
  let runs = 0;
  for (const row of translated) {
    const missing = missingFeatures(row.needs);
    if (!missing.length) runs++;
    for (const feature of missing) pending[feature] = (pending[feature] || 0) + 1;
  }
  return { translated: translated.length, runnable: runs, missingFeatures: pending };
}
