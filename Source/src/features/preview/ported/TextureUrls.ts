import type { TextureFile } from './registry';
import {
  blobFromName,
  contentBlob,
  contentBlobUrls,
  type ContentBlob,
} from '../../../services/desktop/contentPack';

const compiledUrls = import.meta.glob(['./assets/*', '!./assets/*.mp4'], {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

function fileName(file: TextureFile) {
  return typeof file === 'string' ? file : `${file.sha256}.${file.ext}`;
}
function packBlob(file: TextureFile): ContentBlob | undefined {
  return typeof file === 'string' ? blobFromName(file) : contentBlob(file.sha256, file.ext);
}

/**
 * URLs for a texture set, in order. Compiled assets resolve locally; every other
 * content-addressed name or `{sha256, ext}` reference is served from the content pack
 * through one batched lookup. Rejects naming the first file that cannot be resolved.
 */
export async function textureUrls(
  files: readonly TextureFile[],
  compiled: Readonly<Record<string, string>> = compiledUrls,
): Promise<string[]> {
  const urls = files.map((file) =>
    typeof file === 'string' ? compiled['./assets/' + file] : undefined,
  );
  const fromPack = urls.flatMap((url, index) => (url ? [] : [index]));
  const blobs = fromPack.map((index) => packBlob(files[index]));
  const known = blobs.filter((blob): blob is ContentBlob => !!blob);
  const resolved = known.length ? await contentBlobUrls(known) : [];
  let next = 0;
  fromPack.forEach((index, position) => {
    if (blobs[position]) urls[index] = resolved[next++];
  });
  return urls.map((url, index) => {
    if (!url) throw Error('Missing original texture ' + fileName(files[index]));
    return url;
  });
}
