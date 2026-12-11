// Verification of imported titles: renders frames with the title renderer and compares them
// with each design's cover image. Writes only to the scratch content pack it is given.
//
//   node scripts/source-titles/verify.mjs --root QA/titles-pack --report dry.json [--sample 60]
//
// `--report` is a dry-run report (import-source-titles.mjs --dry-run --report) used to draw a
// stratified sample. Results are journaled as verified/failed with scores and written to
// <root>/verification.json.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { blobPath, journal, readManifest } from '../source-pack/index.mjs';
import { downloads } from '../source-resources.mjs';
import { blankSsim, coverInfo, ssimOver } from './compare.mjs';
import { mediaTools } from './media.mjs';
import { runKind } from './run.mjs';
import { designFile } from './pack.mjs';
import { sampleStrata, stratum } from './sample.mjs';

const source = path.resolve(import.meta.dirname, '../..');
const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const at = argv.indexOf(name);
  return at < 0 ? fallback : argv[at + 1];
};
/** A render must beat drawing nothing by this much to count as reproducing the design. */
const MARGIN = 0.02;
const MINIMUM = 0.6;

function renderer() {
  const target = process.env.CARGO_TARGET_DIR || path.join(source, 'target');
  const exe = path.join(target, 'release/examples/title_frames.exe');
  if (!fs.existsSync(exe))
    throw Error(
      `Build first: cargo build --release -p cutline-core --example title_frames (${exe})`,
    );
  return exe;
}

function frameTimes(template) {
  const d = template.duration;
  const times = [template.posterTime ?? d / 2, d * 0.25, d * 0.5, d * 0.75, d * 0.9];
  return [...new Set(times.map((t) => Number(Math.min(t, d - 0.01).toFixed(3))))];
}

/** Render jobs; designs whose cover cannot be decoded are journaled as failed and skipped. */
function jobsFor(entries, { root, tools, frames }) {
  return entries.flatMap((entry) => {
    const cover = blobPath(entry.cover, { root });
    let info;
    try {
      info = coverInfo(cover, tools);
    } catch {
      journalResult(entry, root, { status: 'failed', reason: 'cover image unreadable' });
      return [];
    }
    const times = frameTimes(entry.template);
    const outs = times.map((time, i) => path.join(frames, `${entry.id}-${i}.png`));
    return [{ entry, cover, info, times, outs }];
  });
}

function journalResult(entry, root, record) {
  const category = entry.source.startsWith('title/') ? 'titles' : 'text-animations';
  journal(category, { root }).append({ pack: path.basename(entry.source), ...record });
}

function render(jobs, { root, tools, frames }) {
  const file = path.join(frames, 'jobs.json');
  const payload = jobs.map((job) => ({
    template: job.entry.template,
    width: job.info.width,
    height: job.info.height,
    frames: job.times.map((time, i) => ({ time, out: job.outs[i] })),
  }));
  fs.writeFileSync(file, JSON.stringify({ root, ffmpeg: tools.ffmpeg, jobs: payload }));
  process.stderr.write(execFileSync(renderer(), [file], { encoding: 'utf8', maxBuffer: 1 << 24 }));
}

function score(job, tools) {
  const blank = blankSsim(job.cover, job.info, tools) ?? 0;
  const scores = job.outs.map((out) =>
    fs.existsSync(out) ? (ssimOver(out, job.cover, job.info, tools) ?? 0) : 0,
  );
  const best = Math.max(...scores);
  const at = job.times[scores.indexOf(best)];
  return {
    poster: scores[0],
    best,
    at,
    blank,
    verified: best >= MINIMUM && best >= blank + MARGIN,
  };
}

async function main() {
  const root = path.resolve(option('--root', path.join(source, 'QA/titles-pack')));
  const tools = mediaTools(option('--ffmpeg'));
  const report = JSON.parse(fs.readFileSync(option('--report'), 'utf8'));
  const sample = sampleStrata(report, Number(option('--sample', 60)), (row) => formatOf(row));
  for (const kind of ['title', 'animation']) {
    const names = new Set(sample.filter((row) => row.kind === kind).map((row) => row.pack));
    if (names.size)
      await runKind(option('--source', downloads), kind, { root, tools, force: true, names });
  }
  const wanted = new Set(sample.map(sourceOf));
  const entries = readManifest('titles', { root }).entries.filter(
    (e) => wanted.has(e.source) && e.template && e.cover,
  );
  const frames = path.join(root, 'frames');
  fs.mkdirSync(frames, { recursive: true });
  const strata = new Map(sample.map((row) => [sourceOf(row), stratum(row, formatOf(row))]));
  const jobs = jobsFor(entries, { root, tools, frames });
  for (const job of jobs) job.format = strata.get(job.entry.source);
  render(jobs, { root, tools, frames });
  const results = jobs.map((job) => recordScore(job, tools, root));
  fs.writeFileSync(path.join(root, 'verification.json'), JSON.stringify(results, null, 1));
  console.log(JSON.stringify(distribution(results), null, 2));
}

function recordScore(job, tools, root) {
  const result = {
    id: job.entry.id,
    source: job.entry.source,
    status: job.entry.support.status,
    ...score(job, tools),
  };
  const reason = `ssim=${result.best.toFixed(3)} at=${result.at}s poster=${result.poster.toFixed(3)} blank=${result.blank.toFixed(3)}`;
  journalResult(job.entry, root, { status: result.verified ? 'verified' : 'failed', reason });
  return { ...result, format: job.format };
}

const sourceOf = (row) =>
  row.source ?? `${row.kind === 'animation' ? 'resTextAnimation' : 'title'}/${row.pack}`;

function formatOf(row) {
  if (row.kind === 'animation') return 'animation';
  const file = designFile(path.join(downloads, sourceOf(row)));
  return file?.endsWith('.json') ? 'json' : 'xml';
}

function distribution(results) {
  const edges = [0.9, 0.8, 0.7, 0.6];
  const label = (value) => {
    const edge = edges.find((limit) => value >= limit);
    return edge === undefined ? '<0.6' : `>=${edge}`;
  };
  const buckets = {};
  for (const { best } of results) buckets[label(best)] = (buckets[label(best)] ?? 0) + 1;
  const verified = results.filter((r) => r.verified).length;
  const byStratum = {};
  for (const r of results) {
    byStratum[r.format] ??= { rendered: 0, verified: 0 };
    byStratum[r.format].rendered++;
    if (r.verified) byStratum[r.format].verified++;
  }
  const mean = (key) => results.reduce((sum, r) => sum + r[key], 0) / (results.length || 1);
  return {
    rendered: results.length,
    verified,
    failed: results.length - verified,
    buckets,
    byStratum,
    meanBest: mean('best'),
    meanBlank: mean('blank'),
    meanPoster: mean('poster'),
  };
}

await main();
