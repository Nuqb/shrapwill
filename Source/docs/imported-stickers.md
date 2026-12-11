# Local sticker library

The source editor's Stickers panel stores its downloads in the `element` resource folder.
`node scripts/import-source-stickers.mjs` copies every downloaded sticker into a
local library folder, by default `../App/Stickers` (override with
`SHRAPWILL_STICKERS`). The source follows `source-resources.mjs`: the configured
source editor download folder or `SHRAPWILL_SOURCE_DOWNLOADS`. Category order comes
from the source editor's English category cache (`SHRAPWILL_SOURCE_CATEGORIES` overrides it).

The November 19 refresh holds all 3,289 downloaded stickers (about 9.7 GB). A
probe of the first 3,107 found 3,054 transparent WebM videos (1,730 VP8 and
1,324 VP9 with an alpha layer), 39 opaque WebM, 12 transparent PNG stills and
2 MP4 videos. Each sticker keeps its single original `Data` file byte for byte,
plus its thumbnail. The duplicate `All/Data` copies some resources include are
identical and are not copied twice. Originals in the source editor's folder are only read.

`stickers.json` in the library records each sticker's display name, source
category IDs, relative file and thumbnail, byte count and SHA-256. Only public
display metadata is retained; account fields, keys and download URLs are not.
Placeholder English titles fall back to the original file name. Categories follow
the 40 children of the source editor's Stickers tree in `list_order`; 36 stickers listed only
in categories outside that tree appear under **Other stickers**. Re-running the
importer skips unchanged copies and rewrites the catalog.

## Why a separate folder

The library is far larger than the application and GitHub's release asset limit,
so it is not embedded in the executable, the installer or update packages. The
native `sticker_library` command looks for `Stickers/stickers.json` beside the
running executable or an ancestor `App/Stickers`, which covers portable,
installed-beside and development builds. Without the folder the Stickers tab says
the library is not installed. No installation of the source editor or network access is used
at runtime.

## Runtime

- `sticker_library` reads the catalog (capped at 32 MiB) and grants the asset
  protocol access to the library folder for thumbnails and hover playback.
- `import_sticker` accepts only a catalog ID, resolves its file inside the library
  (no parent or absolute components), and imports it as normal project media.
  An already imported sticker reuses its existing asset.
- The `add_sticker` edit places it on an unlocked "Stickers" overlay lane at the top,
  creating the lane in the same undo step, or on an explicit drop lane.
- The browser renders the grid in pages of 120 cards as it scrolls.

## Transparency

Probing records `alphaCodec` for WebM streams tagged `alpha_mode=1` and for stills
with alpha pixel formats. WebView2 plays alpha WebM directly in preview. FFmpeg's
built-in VP8/VP9 decoders drop the alpha side data, so export selects `libvpx` or
`libvpx-vp9` for those inputs and keeps transparent clips on the RGBA compositing
path. Older projects without the field load as opaque media, as before.

Many of these WebM files hold a single keyframe and no seek index, so FFmpeg's
fast input seek lands mid-stream and fails to decode. Thumbnails, compatible
previews and export therefore decode transparent WebM from its first frame and
trim to the needed offset in the filter graph (audio is trimmed the same way).
