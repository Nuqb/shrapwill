# Sound-effect folders

`scripts/import-sound-folder.mjs` adds a folder of loose audio files, such as a
downloaded sound-effect pack, to the content pack's `manifests/audio.json`. The items
appear in the Audio tab under **Sound effects**, by category, and are added to a project
like any other library sound. The folder is only read; files are copied into the
content-addressed store (`docs/architecture.md`, "Content pack").

```
node scripts/import-sound-folder.mjs --folder <dir> --collection <id> [--root <pack>]
  [--skip-levels <n>] [--default-category "<relative folder>=<Category>"]...
  [--dry-run] [--list]
```

- MP3, WAV, Ogg and M4A files are imported (the container is detected from the file's
  first bytes). Other files are reported and skipped. Duration is probed with FFprobe
  (`SHRAPWILL_FFPROBE`, otherwise `App/ffprobe.exe`).
- Entry: `{id: "audio:sfx:<collection>:<path slug>", role: "sound-effect", name,
category, categories, duration, file, cover, source: {collection, file}}`.
- The cover is a 288x162 PNG of the sound's waveform drawn by FFmpeg
  (`SHRAPWILL_FFMPEG`, otherwise `App/ffmpeg.exe`), coloured by the first category.
  A dry run probes and hashes but writes no blobs or covers.
- Byte-identical files are listed once, under the union of their categories. A file
  already listed by another source is not added again.
- Re-running with the same `--collection` replaces that collection's entries, so a run
  can be repeated after changing the rules. Each file is journaled in
  `journal/<collection>.jsonl`.

## Names and categories

`scripts/sound-folder.mjs` holds the rules. Names come from the file name with
download-site tags (`y2mate.com`, `(320 kbps)`, `- Sound Effect`, site download ids,
uploader prefixes) removed and words capitalized; repeated names get `(2)`, `(3)`.

Categories are keyword matches on each folder name (deepest first) and then the file
name, for example `GUN SFX/Rifles` gives Guns, `Swishes` gives Whoosh and
`Epic Cinematic Trailer Impact` gives Impact and Cinematic. `--skip-levels` ignores the
first folder levels when they name sub-packs (for example "450 cinematic sound
effects") rather than kinds of sound. When nothing matches, the folder's
`--default-category` is used, otherwise Other.

## December 2026: UR Fast Editor SFX pack

```
node scripts/import-sound-folder.mjs --collection urfasteditor-sfx --skip-levels 1 ^
  --folder "<Desktop>/1000+UR.FASTEDITOR SFX/1000+UR.FASTEDITOR SFX" ^
  --default-category "230 mixed sound effcts=Memes"
```

936 audio files, 39 byte-identical copies, 897 library sounds. The pack's preview video
(`336 SFX/MIX/Soundfx.mp4`) is skipped. The largest categories are Whoosh (297),
Memes (162), Transition (156), Cinematic (80), Guns (57), Impact (54) and Glitch (48);
new categories include Guns, Riser, Sub Drop, Slow Motion, Impact, Trains, Foley and
Money.
