// Layered titles listed in the external content pack's titles manifest.
import {
  contentManifest,
  type ContentBlob,
  type ContentManifest,
} from '../../services/desktop/contentPack';
import type { TitleTemplate } from '../../titleTemplate';

export type PackTitleStatus = 'ready' | 'partial' | 'unsupported';
export interface PackTitle {
  id: string;
  name: string;
  category?: { id: string; path: string[] };
  cover?: ContentBlob;
  /** Absent when the design cannot be drawn; `support.reasons` says why. */
  template?: TitleTemplate;
  support: { status: PackTitleStatus; reasons: string[] };
}

/** Library and timeline identifier of a pack title; built-in styles never contain ':'. */
const PREFIX = 'pack:';
export const packTitleStyle = (id: string) => `${PREFIX}${id}`;
export const isPackTitleStyle = (style: string) => style.startsWith(PREFIX);

const statuses: readonly string[] = ['ready', 'partial', 'unsupported'];
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Shape check for manifest rows; malformed rows are skipped rather than shown broken. */
export function isPackTitle(value: unknown): value is PackTitle {
  if (!isObject(value) || typeof value.id !== 'string' || typeof value.name !== 'string')
    return false;
  const support = value.support;
  if (!isObject(support) || !statuses.includes(String(support.status))) return false;
  if (!Array.isArray(support.reasons)) return false;
  const template = value.template;
  if (template !== undefined && (!isObject(template) || !Array.isArray(template.layers)))
    return false;
  return support.status === 'unsupported' || template !== undefined;
}

let source: ContentManifest | undefined;
let titles: PackTitle[] = [];
/** Valid pack titles in manifest order, cached per loaded manifest. */
export function packTitles(): PackTitle[] {
  const manifest = contentManifest('titles');
  if (manifest !== source) {
    source = manifest;
    titles = (manifest?.entries ?? []).filter(isPackTitle);
  }
  return titles;
}

export function packTitleByStyle(style: string): PackTitle | undefined {
  if (!isPackTitleStyle(style)) return undefined;
  const id = style.slice(PREFIX.length);
  return packTitles().find((title) => title.id === id);
}

/** Short, user-facing note for designs that cannot be drawn or are drawn simplified. */
export function packTitleNotice(title: PackTitle): string | undefined {
  const reasons = title.support.reasons.slice(0, 3).join('; ');
  if (title.support.status === 'unsupported')
    return `Unavailable: ${reasons || 'this design uses features Shrapwill cannot draw yet'}.`;
  if (title.support.status === 'partial') return `Drawn without some details: ${reasons}.`;
  return undefined;
}
