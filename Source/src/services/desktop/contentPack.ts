import { assetUrl, call, desktop } from './client';

/** Optional external content: manifests and content-addressed media files. */
export const contentKinds = [
  'titles',
  'effects',
  'transitions',
  'overlays',
  'motions',
  'audio',
  'media',
] as const;
export type ContentKind = (typeof contentKinds)[number];
export interface ContentBlob {
  sha256: string;
  ext: string;
}
export interface ContentManifest<Entry = unknown> {
  version: 1;
  entries: Entry[];
}
export interface ContentFont extends ContentBlob {
  family: string;
  style: string;
  weight: number;
}
export interface ContentPackStatus {
  root: string;
  available: boolean;
  source: 'environment' | 'setting' | 'default';
}

const hashPattern = /^[0-9a-f]{64}$/;
const extensionPattern = /^[a-z0-9]{1,8}$/;
let loading: Promise<ContentPackStatus | undefined> | undefined;
let manifests = new Map<ContentKind, ContentManifest>();
let fonts: ContentFont[] = [];
let blobUrls = new Map<string, Promise<string | undefined>>();

/** Normalizes a blob reference; invalid references resolve to undefined. */
export function contentBlob(sha256: string, ext: string): ContentBlob | undefined {
  const blob = { sha256: sha256.toLowerCase(), ext: ext.replace(/^\./, '').toLowerCase() };
  return hashPattern.test(blob.sha256) && extensionPattern.test(blob.ext) ? blob : undefined;
}
/** Parses the `<sha256>.<ext>` names used by texture recipes. */
export function blobFromName(name: string): ContentBlob | undefined {
  const dot = name.indexOf('.');
  return dot < 0 ? undefined : contentBlob(name.slice(0, dot), name.slice(dot + 1));
}

/** Manifests arrive as raw JSON bytes (empty when unavailable). */
function decodeManifest(value: unknown): ContentManifest | null {
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : (value as Uint8Array);
    if (!bytes.byteLength) return null;
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as ContentManifest;
    } catch {
      return null;
    }
  }
  return (value as ContentManifest | null) ?? null;
}
async function readManifests() {
  const next = new Map<ContentKind, ContentManifest>();
  const results = await Promise.all(
    contentKinds.map(async (kind) =>
      decodeManifest(await call<unknown>('content_manifest', { kind })),
    ),
  );
  results.forEach((manifest, index) => {
    if (manifest && Array.isArray(manifest.entries)) next.set(contentKinds[index], manifest);
  });
  return next;
}
async function readPack(): Promise<ContentPackStatus | undefined> {
  if (!desktop) return undefined;
  try {
    const status = await call<ContentPackStatus>('content_pack_status');
    if (!status.available) return status;
    [manifests, fonts] = await Promise.all([readManifests(), call<ContentFont[]>('content_fonts')]);
    return status;
  } catch {
    // An unreadable pack only makes its presets unavailable.
    return undefined;
  }
}

const loadedListeners = new Set<() => void>();
/** Calls `listener` after every completed (re)load, including failed ones. */
export function onContentPackLoaded(listener: () => void) {
  loadedListeners.add(listener);
  return () => void loadedListeners.delete(listener);
}

/** Loads the pack once; later calls share the same result. */
export function loadContentPack() {
  loading ??= readPack().then((status) => {
    loadedListeners.forEach((listener) => listener());
    return status;
  });
  return loading;
}
/** Clears cached manifests and URLs, then loads the pack again. */
export function reloadContentPack() {
  manifests = new Map();
  fonts = [];
  blobUrls = new Map();
  loading = undefined;
  return loadContentPack();
}
/** Persists a pack location (null restores the default) and reloads it. */
export async function setContentPackRoot(root: string | null) {
  await call<ContentPackStatus>('set_content_pack_root', { root });
  return reloadContentPack();
}
/** A loaded manifest; undefined until loading completes or when absent. */
export function contentManifest<Entry = unknown>(kind: ContentKind) {
  return manifests.get(kind) as ContentManifest<Entry> | undefined;
}
export function contentFonts(): readonly ContentFont[] {
  return fonts;
}
/** A webview URL for a verified blob, or undefined when it is unavailable. */
export function contentBlobUrl(blob: ContentBlob): Promise<string | undefined> {
  const normalized = contentBlob(blob.sha256, blob.ext);
  if (!normalized || !desktop) return Promise.resolve(undefined);
  return cached(urlKey(normalized), () => contentBlobPath(normalized).then(toAssetUrl));
}
/** The local file path of a verified blob that preview media elements may load. */
export function contentBlobPath(blob: ContentBlob): Promise<string | undefined> {
  const normalized = contentBlob(blob.sha256, blob.ext);
  if (!normalized || !desktop) return Promise.resolve(undefined);
  return cached(pathKey(normalized), () =>
    call<string | null>('content_blob', { ...normalized })
      .then((path) => path ?? undefined)
      .catch(() => undefined),
  );
}
/** Most blobs sent in one `content_blobs` request; the desktop side accepts up to 2048. */
const blobBatchSize = 1024;
/**
 * Webview URLs for several verified blobs, in order, resolved with one desktop request for
 * every blob not already known. Later single lookups of these blobs reuse the results.
 */
export function contentBlobUrls(blobs: readonly ContentBlob[]): Promise<(string | undefined)[]> {
  const pending: { blob: ContentBlob; settle: (path: string | undefined) => void }[] = [];
  const urls = blobs.map((blob) => {
    const normalized = contentBlob(blob.sha256, blob.ext);
    if (!normalized || !desktop) return Promise.resolve(undefined);
    return cached(urlKey(normalized), () =>
      cached(
        pathKey(normalized),
        () => new Promise((settle) => pending.push({ blob: normalized, settle })),
      ).then(toAssetUrl),
    );
  });
  for (let start = 0; start < pending.length; start += blobBatchSize)
    void resolveBatch(pending.slice(start, start + blobBatchSize));
  return Promise.all(urls);
}
async function resolveBatch(
  batch: { blob: ContentBlob; settle: (path: string | undefined) => void }[],
) {
  const paths = await call<(string | null)[]>('content_blobs', {
    blobs: batch.map(({ blob }) => blob),
  }).catch(() => []);
  batch.forEach(({ settle }, index) => settle(paths[index] ?? undefined));
}
const urlKey = (blob: ContentBlob) => `content_blob:${blob.sha256}.${blob.ext}`;
const pathKey = (blob: ContentBlob) => `content_blob_path:${blob.sha256}.${blob.ext}`;
const toAssetUrl = (path: string | null | undefined) => (path ? assetUrl(path) : undefined);
/** Shares one lookup per key until the pack is reloaded; failures resolve to undefined. */
function cached(key: string, lookup: () => Promise<string | undefined>) {
  let value = blobUrls.get(key);
  if (!value) {
    value = lookup();
    blobUrls.set(key, value);
  }
  return value;
}
/** Like `contentBlobUrl`, for cover images: served from a local cache after first use. */
export function contentCoverUrl(blob: ContentBlob): Promise<string | undefined> {
  return resolvedUrl('content_cover', blob);
}
function resolvedUrl(command: string, blob: ContentBlob): Promise<string | undefined> {
  const normalized = contentBlob(blob.sha256, blob.ext);
  if (!normalized || !desktop) return Promise.resolve(undefined);
  return cached(`${command}:${normalized.sha256}.${normalized.ext}`, () =>
    call<string | null>(command, { ...normalized })
      .then(toAssetUrl)
      .catch(() => undefined),
  );
}
