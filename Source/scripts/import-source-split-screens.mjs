// Builds the bundled Split Screen templates from the source editor's downloaded layouts
// (`montage/`). Only the plain layouts of the Basic category are kept: each cell
// becomes a masked, numbered slot to replace with your own clip and divider lines
// become a masked white layer. Layouts that carry decoration videos are skipped,
// so the bundle contains none of its media. Output: `templates/` (catalog, layouts
// and the generated cell images) and `src-tauri/src/template_bundle.rs`.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { downloads, read } from './source-resources.mjs';
import { categoryTree } from './source-paths.mjs';
import { layoutMasks, parseLayoutXml } from './split-screen-layout.mjs';

const source = path.resolve(import.meta.dirname, '..');
const workspace = path.resolve(source, '..');
const bundle = path.resolve(
  process.env.SHRAPWILL_TEMPLATE_BUNDLE || path.join(source, 'templates'),
);
const ffmpeg = path.join(workspace, 'App/ffmpeg.exe');
const categoryFile = categoryTree;
const GROUP = { id: '113532', name: 'Split Screen' };
const KEPT_CATEGORY = 'Basic';
// The preview plays at most eight layers at once: cells and dividers.
const MAX_LAYERS = 8;
// Neutral slot colors so neighboring cells stay distinguishable before replacement.
const CELL_COLORS = ['0x3a4352', '0x4a5568', '0x2f3a48', '0x56607a', '0x354052', '0x4f5a6e'];
const FONT = 'C\\:/Windows/Fonts/segoeuib.ttf';

const json = (file) => JSON.parse(read(file));

// ---- Generated media ----
function generated(relative, filter) {
  const destination = path.join(bundle, relative);
  if (!fs.existsSync(destination)) {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    execFileSync(ffmpeg, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      filter,
      '-frames:v',
      '1',
      destination,
    ]);
  }
  return relative;
}
// Square so a cell of any shape, covered by the picture, shows the centered number.
const cellSlot = (index) =>
  generated(
    `cells/Cell ${index}.png`,
    `color=c=${CELL_COLORS[(index - 1) % CELL_COLORS.length]}:s=1280x1280,` +
      `drawtext=fontfile='${FONT}':text='${index}':fontsize=200:fontcolor=white@0.8:` +
      'x=(w-text_w)/2:y=(h-text_h)/2',
  );
const divider = () => generated('cells/divider.png', 'color=c=white:s=64x64');

// ---- Layouts ----
function variant(directory, media) {
  const data = path.join(directory, 'Data');
  const info = parseLayoutXml(read(path.join(data, 'data.xml')));
  if (!info.schema || !fs.existsSync(path.join(data, info.schema))) return null;
  if (info.overlay && fs.existsSync(path.join(data, info.overlay))) return 'decorated';
  const masks = layoutMasks(json(path.join(data, info.schema)), info);
  const layerCount = masks.cells.length + (masks.strokes ? 1 : 0);
  if (!masks.cells.length || layerCount > MAX_LAYERS) return null;
  const key = (file, slot, name) => {
    if (!media.has(file)) media.set(file, { key: `m${media.size}`, file, slot, name });
    return media.get(file).key;
  };
  const clip = (extra) => ({ start: 0, duration: info.duration, ...extra });
  const layers = masks.cells.map((cell) => ({
    kind: 'video',
    clips: [
      clip({
        media: key(cellSlot(cell.index), true, `Cell ${cell.index}`),
        mask: { keys: cell.keys },
      }),
    ],
  }));
  if (masks.strokes)
    layers.push({
      kind: 'video',
      clips: [
        clip({
          media: key(divider(), false, 'Divider'),
          fit: 'frame',
          mask: { keys: masks.strokes },
        }),
      ],
    });
  const aspect = path.basename(directory).replace('_', ':');
  return { aspect, width: masks.width, height: masks.height, duration: info.duration, layers };
}

// Cells animate in and out; mid-clip shows the settled layout.
function settled(keys, duration) {
  const middle = duration / 2;
  const key = keys.filter((k) => k.at <= middle).at(-1) ?? keys[0];
  return key.paths[0];
}
// Cell outlines of the settled layout, for the library card's diagram.
function diagram(variant) {
  const [w, h] = variant.aspect.split(':').map(Number);
  const cells = variant.layers
    .map((layer) => layer.clips[0])
    .filter((clip) => !clip.fit)
    .map((clip, index) => ({
      index: index + 1,
      points: settled(clip.mask.keys, variant.duration).map(([x, y]) => [
        +x.toFixed(4),
        +y.toFixed(4),
      ]),
    }));
  return { aspect: [w, h], cells };
}

function convert(folder, directory, totals) {
  const resource = json(path.join(folder, 'resinfo.json'));
  const id = `split_${directory.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  const media = new Map();
  const variants = fs
    .readdirSync(folder)
    .filter(
      (name) => /^\d+_\d+$/.test(name) && fs.existsSync(path.join(folder, name, 'Data/data.xml')),
    )
    .map((name) => variant(path.join(folder, name), media));
  if (variants.includes('decorated')) {
    totals.decorated++;
    return null;
  }
  const usable = variants.filter(Boolean);
  if (!usable.length) {
    totals.skipped.push(`${directory}: no layout within ${MAX_LAYERS} layers`);
    return null;
  }
  fs.mkdirSync(path.join(bundle, 'layouts'), { recursive: true });
  fs.writeFileSync(
    path.join(bundle, 'layouts', `${id}.json`),
    JSON.stringify({ id, media: [...media.values()], variants: usable }) + '\n',
  );
  totals.layouts += usable.length;
  return {
    id,
    name: resource.titles?.en?.trim() || resource.slug || directory,
    group: GROUP.id,
    sourceCategories: resource.categories || [],
    diagram: diagram(usable.find((v) => v.aspect === '16:9') ?? usable[0]),
    aspects: usable.map((v) => v.aspect),
    duration: usable[0].duration,
    slots: usable[0].layers.filter((l) => !l.clips[0].fit).length,
    textSlots: 0,
  };
}

// ---- Catalog ----
function findCategory(tree, id) {
  if (!tree || typeof tree !== 'object') return undefined;
  if (String(tree.id) === id && tree.title) return tree;
  for (const value of Object.values(tree)) {
    const found = findCategory(value, id);
    if (found) return found;
  }
  return undefined;
}
function groupCategories() {
  const node = fs.existsSync(categoryFile) ? findCategory(json(categoryFile), GROUP.id) : undefined;
  const children = [...(node?.children || [])]
    .sort((a, b) => a.list_order - b.list_order)
    .map((child) => ({ id: String(child.id), name: child.title, children: [] }));
  return { id: GROUP.id, name: GROUP.name, children };
}
const nameKey = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
function assign(sourceCategories, group) {
  const ids = new Set([GROUP.id]);
  for (const category of sourceCategories) {
    const match = group.children.find(
      (c) => c.id === String(category.id) || nameKey(c.name) === nameKey(category.name),
    );
    if (match) ids.add(match.id);
  }
  return [...ids];
}

// The source library reuses some names (two different layouts are "Split Screen 30"). A repeat
// takes the next unused number in its series.
function uniqueNames(templates) {
  const taken = new Set();
  for (const template of templates) {
    if (taken.has(template.name)) {
      const base = template.name.replace(/\s*\d+$/, '');
      let number = 1;
      while (taken.has(`${base} ${number}`)) number++;
      template.name = `${base} ${number}`;
    }
    taken.add(template.name);
  }
}

// ---- Rust embedding ----
function writeRustBundle(templates) {
  const rel = (file) =>
    path.relative(path.join(source, 'src-tauri/src'), file).replaceAll('\\', '/');
  const layoutArms = templates
    .map(
      (t) =>
        `        "${t.id}" => Some(include_str!("${rel(path.join(bundle, 'layouts', `${t.id}.json`))}")),`,
    )
    .join('\n');
  const media = fs.readdirSync(path.join(bundle, 'cells')).sort();
  const mediaArms = media
    .map(
      (name) =>
        `        "cells/${name}" => Some(include_bytes!("${rel(path.join(bundle, 'cells', name))}")),`,
    )
    .join('\n');
  fs.writeFileSync(
    path.join(source, 'src-tauri/src/template_bundle.rs'),
    `// Generated by scripts/import-source-transitions-split-screens.mjs; do not edit.
pub(crate) const CATALOG: &str = include_str!("${rel(path.join(bundle, 'catalog.json'))}");
pub(crate) fn layout(id: &str) -> Option<&'static str> {
    match id {
${layoutArms}
        _ => None,
    }
}
pub(crate) fn media(file: &str) -> Option<&'static [u8]> {
    match file {
${mediaArms}
        _ => None,
    }
}
`,
  );
}

// ---- Main ----
fs.rmSync(path.join(bundle, 'layouts'), { recursive: true, force: true });
const root = path.join(downloads, 'montage');
const totals = { layouts: 0, decorated: 0, skipped: [] };
const group = groupCategories();
const kept = group.children.find((c) => c.name === KEPT_CATEGORY);
const templates = [];
for (const directory of fs.readdirSync(root).sort()) {
  const folder = path.join(root, directory);
  if (!fs.existsSync(path.join(folder, 'resinfo.json'))) continue;
  try {
    const template = convert(folder, directory, totals);
    if (!template) continue;
    const categories = assign(template.sourceCategories, group);
    if (kept && !categories.includes(kept.id)) {
      fs.rmSync(path.join(bundle, 'layouts', `${template.id}.json`));
      continue;
    }
    const { sourceCategories: _source, ...entry } = template;
    templates.push({ ...entry, categories });
  } catch (error) {
    totals.skipped.push(`${directory}: ${error.message.split('\n')[0]}`);
  }
}
templates.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
uniqueNames(templates);
const used = new Set(templates.flatMap((t) => t.categories));
const categories = [{ ...group, children: group.children.filter((c) => used.has(c.id)) }];
fs.writeFileSync(
  path.join(bundle, 'catalog.json'),
  JSON.stringify({ version: 2, categories, templates }, null, 1) + '\n',
);
writeRustBundle(templates);
console.log(
  `Bundled ${templates.length} split-screen layouts (${totals.layouts} aspect variants); ` +
    `${totals.decorated} with decoration videos left out.`,
);
for (const line of totals.skipped) console.log(`Skipped ${line}`);
