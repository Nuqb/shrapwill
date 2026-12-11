// Where the local importers find the editor whose resources they read. The real
// locations are personal, so they live in an ignored file beside the public config.
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve(import.meta.dirname, '../config/source-editor.local.json');
const local = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
const roaming = process.env.APPDATA || '.';

/** Folder with one subfolder for each installed version. */
export const installationsRoot = local.installations || 'C:/Program Files/Source Editor';
export const fallbackVersion = local.version || '0.0.0';
/** The editor's data folder under the roaming profile. */
export const profile = path.join(roaming, local.profile || 'Source Editor');
export const settingsFile = path.join(profile, local.settings || 'Settings.xml');
/** Name of the resource folder inside the editor's download folder. */
export const downloadFolder = local.downloadFolder || 'Library';
export const categoryTree =
  process.env.SHRAPWILL_SOURCE_CATEGORIES ||
  local.categoryTree ||
  'C:/ProgramData/Source Editor/categoryTree.json';
export const titleRoot = local.titleRoot || path.join(profile, 'Download', downloadFolder, 'title');
/** Process names the download helper accepts as the editor's window. */
export const processNames = local.processNames || ['Source Editor'];

// Checked-in inventories use a neutral folder name. Journals, identifiers and the
// content library keep the folder's real name, so repeated imports still match.
const neutralFolder = 'Library';
const swap = (source, from, to) =>
  source.startsWith(`Download/${from}/`)
    ? `Download/${to}/` + source.slice(from.length + 10)
    : source;
export const fromInventory = (source) => swap(source, neutralFolder, downloadFolder);
export const toInventory = (source) => swap(source, downloadFolder, neutralFolder);
/** A resource's path below its category, such as `transition/<pack>`. */
export const withoutDownload = (source) => source.replace(/^Download\/[^/]+\//, '');
