# Shrapwill

A local Windows video editor built with a Rust editing core, Tauri 2, React, TypeScript, WebGL 2, Web Audio, and bundled FFmpeg 8.1.2. The workspace uses a familiar panel arrangement, with original Shrapwill branding. No accounts, telemetry, or cloud processing. This guide also preserves historical development notes; see the project README for the current release overview.

For development, start with [CONTRIBUTING.md](../CONTRIBUTING.md) and [architecture](architecture.md). The supplied [software quality guideline](quality/software-quality.md) is a standing project standard, surfaced by `AGENTS.md` and an always-applied editor rule. Version 0.5.0 separates the application into focused modules and adds formatting, linting, structural regression checks, and an explicit [remaining-debt audit](quality/audit.md). Its server-related examples do not introduce a network backend into Shrapwill.

## App icon

Version 0.4.4 uses an orange rounded-square face-and-mask icon with edge-to-edge framing for a fuller taskbar appearance. The human face is entirely blank; its outline and hairstyle preserve the supplied likeness, while the held mask carries the smile. The master artwork is `src-tauri/icons/shrapwill-master.png`; `node scripts/icon.mjs` rebuilds Windows icon sizes and the interface logo. The original reference photograph is not bundled.

## Using the editor

1. Open `App/shrapwill.exe` in the supplied folder, or install Shrapwill with the Windows installer. Portable shortcuts use the stable launcher, which opens the current verified local build. An editor already open keeps running safely.
2. Choose **New project**, a project name, aspect ratio, and frame rate. To change an existing timeline, open **File → Project Settings**, choose an aspect ratio, resolution, and frame rate, then click **Apply**. **Ctrl+Z** restores the previous format and clip timing.
3. Click **Import**, or drop video, audio, and images onto the window. The background job prepares preview copies, thumbnails, and audio waveforms. You can cancel it from the progress card.
4. Drag imported media onto a compatible track, or use the small **+** on a media card. A placement outline shows where releasing will put the clip; Escape cancels. Click its thumbnail to preview the source. Clips can be placed while background artwork or compatible playback is still being prepared.
5. Drag clips to arrange them. When you drag media, titles or effects in from the library, the outlined preview in the lane shows where it will land; with snapping on, its start or end snaps to the playhead, the timeline start, clip edges and keyframes. Dropping leaves the playhead where it was. Photos show no length on their media cards. To change how long a photo stays on screen, select it and type a length in seconds in the **Speed** tab's **Duration** box, then press Enter or click away; photos have no playback speed. Any number box can be emptied with Backspace and retyped; leaving one blank restores its previous value. Drag an edge to trim. When you zoom out far enough that a clip is drawn very narrow, its trim edges get thinner so you can still grab the middle to move it. Below about 12 pixels wide the trim edges are hidden and the whole clip moves; zoom in to trim it. Select a clip and use the properties panel to adjust its picture, color, sound, and fades. Use the timeline **+** menu to add tracks.
6. Titles reuse an unlocked title lane, or create the first overlay lane when needed. Edit the wording, size, and color in the Video properties panel. Picked a style preset by mistake? The first preset, **None**, puts back the style and color the title had before you started trying presets. Choose a transition for the incoming clip to overlap it with the previous clip.
7. Save your `.cutline` project. Choose **Export** to save a video, the sound alone or a still frame from your original media, independent of preview resolution.

The eye button controls picture visibility. The speaker button controls track audio. A locked track and its linked clips cannot be edited. Right-click a video clip with sound and choose Detach audio to move its sound to an audio track that is free at that time; Shrapwill adds a new audio track when none is. Detaching audio creates linked audio and video clips: moving, trimming, splitting, and deleting either selects the linked edit. Gain and fade adjustments affect the selected clip.

## Finding favorite assets

Hover over an asset or inspector preset and click the heart in its upper-right corner. You can also reach the heart with Tab and press Enter or Space. Select **Favorites** beside the library search box to see saved items in the current tab. For a selected clip, open the relevant inspector preset list and select **Favorites** there. Click a filled heart to remove the item.

Favorites are saved on this computer across projects and restarts. Imported media appears in Favorites when the project contains the file.

## Application updates

Updater-enabled builds check the latest stable GitHub release when Shrapwill
starts. Open **Settings → Updates** to check manually or disable startup checks.
Choose **Download update** when a newer version is available. Portable copies
can install it for the next launch while you keep editing. Installed copies
offer **Install and restart**. Restarting uses the save/discard/keep-editing
prompt, and active media operations must finish first. No editor session is
force-closed by an update. Earlier builds need one manual installation of an
updater-enabled release before they can receive future in-app updates.

## Closing and unsaved changes

The Windows X button closes a saved project directly. If the project has unsaved changes, Shrapwill shows its own dark-themed confirmation with **Save changes**, **Discard changes**, and **Keep editing**. Save changes saves first and closes only after success. Cancelling the file picker or a save failure keeps the editor open. Escape and the dialog X mean Keep editing. Focus remains inside the dialog, and repeated close requests do not open extra copies. The same confirmation is used before opening, creating, or recovering another project.

Version 0.4.1 fixes the original close failure caused by a missing message-dialog permission and replaces the standard discard message with the custom interface. Shutdown cancels media jobs and blocks additional recovery autosaves.

## Track selection, titles, and dragging

Click a track name, unused header space, or empty space after a lane's last clip to select the whole track. Clicking the empty space between two clips (or before a track's first clip) highlights that gap instead. Click the **×** in the gap's top-right corner to delete it: every later clip on that track, with its linked clips, moves left to close the gap in one undo step. Locked tracks have no gaps to delete. Ctrl+click toggles additional tracks. Clicking clips and existing buttons keeps their individual actions. The ruler still moves the playhead; selecting a lane does not seek or edit the project. Right-click a selected header to keep the group and choose **Delete selected tracks**; Delete also acts on selected tracks. Right-clicking an unselected header selects only that lane. Track deletion includes its clips, respects locks, leaves other lanes' clips intact, and is one undo step. Deleting a linked audio lane does not delete its video. Ctrl+A selects all unlocked tracks when track selection is active; clicking a clip returns to clip selection.

The **Stickers** tab browses animated, transparent stickers by category. (Library tabs have no Trending category; every item is under **All** and its other categories.) Hover a sticker to play it. Use its **+**, double-click it, or drag it onto a video lane. Automatic additions reuse an unlocked Stickers lane above the main video and find free space from the playhead; the first addition creates that lane in the same undo step. A placed sticker becomes ordinary project media, so its position, scale, opacity, timing and trimming are edited like any other clip, and its transparency is kept in preview and export. Stickers are read from the local `Stickers` folder beside Shrapwill; without that folder the tab explains that the library is not installed.

The **Templates** tab lists **Split Screen** layouts. Each card draws the layout's numbered cells and shows its length. Click a card to preview the layout in the player at your project's shape. Use its **+**, double-click it, or drag it onto the timeline: the layout is added at the playhead as new tracks above your video, one track per cell, in one undo step. The layout closest to your project's shape is used. Each cell starts as a numbered placeholder; right-click a cell clip and choose **Replace media…** to put your own clip in it with the same timing, position and mask. Some layouts animate their cells and divider lines.

The **Split Screen** group holds layouts that divide the frame into cells (End Screen, Festival, Mock-up, Comic, Sports, Vlog, Game, Love, Social Media and Basic). Each cell is its own track holding a grey still named "Cell 1", "Cell 2" and so on; right-click a cell and choose **Replace media…** to fill it. The new clip is centered in its cell and scaled to cover it, and you can then move or scale it inside the cell: the cell's shape stays fixed to the frame. Layouts can animate their cells and divider lines over their five seconds, and many add an animated frame on top. Cells keep their shape when split or trimmed; property edits do not change the shape. Preview and export draw the cells identically.

**Blend modes.** Video > Basic > Compositing has a **Blend Mode** menu beside Opacity: Normal, Darken, Multiply, Color Burn, Linear Burn, Lighten, Screen, Color Dodge, Linear Dodge, Overlay, Soft Light, Hard Light, Vivid Light, Linear Light, Pin Light, Hard Mix, Difference, Exclusion, Subtract and Divide. A blended clip combines with everything below it. Turning Compositing off also turns blending off.

**Transform.** In Video > Basic, use the lock between Width and Height to resize them together or independently. Drag a number left or right to adjust it, or click to select the entire value and type a replacement. **Anchor Point** offsets the pivot for scaling and rotation in project pixels. **Path Curve** shows the selected clip's keyframed position path in the paused timeline preview. **Corner Radius** rounds all four corners of the cropped picture by the same amount.

**Motion Blur** appears in two places in the Video panel. Inside **Transform**, expand Motion Blur to see Shutter Angle, Shutter Phase and Samples. Turn on the switch to adjust how keyframed or preset movement blurs. Type or drag either degree value, and use the Samples slider to set the number of samples. Click the diamond beside a setting to key it at the playhead, then move the playhead and edit that setting to add another key. Below **Compositing**, the separate **Motion Blur** section blends neighboring source frames. Range sets the time window, Intensity sets the blend, and Direction selects earlier, later, or centered frames. These controls are available on video footage and appear dimmed on still images and titles.

**Player speed.** The fast-forward button beside full screen plays the player at 1×, 2× or 4× (each click moves to the next). To pick an exact speed, type one from 0.1× to 4× (in tenths) in the box next to it. This changes only how fast you watch the preview, with audio kept at its normal pitch; clip timing and exports are unchanged. The speed is remembered on this computer.

**Titles tab bar.** A bar stays at the bottom of the Titles tab while you scroll. **Use Custom Title** opens your saved custom titles and caption styles; picking one gives the selected text that title's style, colour, size and formatting while keeping its words. **Apply to all** opens a small menu above it: copy the selected title's look to every title on its track, or to every title in the project. A caption's look goes only to other captions, a plain title's only to plain titles. Animated template titles and locked tracks are left unchanged, and each use is one undo step.

Click a clip in the paused player to show its outline and open its inspector. Drag the selected picture to move it or drag a corner to resize it proportionally. Selecting a clip on the timeline opens the inspector and clears the player outline. Clips on locked tracks show an outline with their controls disabled.

As you move the selection, its center snaps to the frame’s horizontal and vertical centerlines. Its edges snap to the matching frame edges. Dotted guides show each active alignment. Keep dragging past a guide to move freely again.

**Crop and Zoom.** Open the tool on a selected clip to crop the source frame at the playhead. Applying a crop saves the ratio with that clip. When the crop matches the project ratio, applying it centers the clip and fits its scale to the frame at the playhead.

**Keyframes.** Width, Height, Position, Anchor Point, Rotation, Corner Radius, Opacity and the Audio tab's Volume have ◀ ◆ ▶ controls. ◆ adds or removes a keyframe at the playhead. ◀ and ▶ jump to adjacent keyframes. Once a property has keyframes, editing it adds or updates a key at the playhead. With **Auto start keyframes** on (in the timeline's keyframe view menu or the Keyframes tab), changing a property that has no keyframes while the playhead is past the clip start animates it instead: a smooth change from its old value at the clip start to the new value at the playhead, so a zoom or slide takes one edit. When the playhead is on a key, **Keyframe curve** shows a picture of the change toward the next key; click it to open that change in the Keyframes tab. Resetting Transform removes its keyframes.

**Keyframes tab.** The inspector's Keyframes tab lists every animated property of the selected clip with a small graph of its values. Pick one to edit a single change (the stretch between two keys): its From and To values, Start and Length in seconds, and its curve. The large curve has two handles; drag them to draw your own timing, and a dot below replays the motion. **Save curve** keeps a drawn curve in **My curves**; **Use on all** gives every change of that property the same curve; **Flip** swaps the start and end values; **Add reverse** copies the change backwards (a zoom in becomes a zoom back out) and lets you click on the timeline where it should play; **Delete** removes the change. Changes of different properties that start and end at the same moments, such as the Width, Height and Position keys a Transform ◆ adds, are linked: curves, retiming, Add reverse and Delete apply to all of them, and the link button in the change's header (**N linked** / **Only this**) switches to editing one property alone. Below are pictures of every curve: Linear, Ease in, Ease out, Ease in and out and Hold, gentle and strong curves, curves that wind up or overshoot, and bounces and springs. ‹ and › step through the property's changes. With no change open, **Curve for the whole clip** gives every change on the clip one curve, such as Glide for a smooth zoom and slide, and keyframes you add afterwards start with that curve too.

**Keyframes on the timeline.** The keyframe view menu in the timeline toolbar chooses how keyframes appear. **Diamonds** (the default) sits along the bottom of a clip's thumbnails and moves with the clip during trims and splits. Markers shrink as you zoom out. Teal circles mark volume keyframes on audio tracks and in a video's waveform strip. Picture keyframes use diamonds. Each row edits its own keys. Click a diamond to select that keyframe and its clip, which opens the clip in the right panel, and move the playhead to it; press Delete or Backspace to remove the selected keyframe. Drag a diamond left or right to retime every key in its row at that moment, or right-click it for a small menu: a row of curve icons (Linear, Ease in, Ease out, Ease in and out, Hold) sets the curve to the next keyframe, **Open in Keyframes panel** opens that keyframe in the Keyframes tab for navigation, more curves and Add reverse, and **Delete keyframe** removes it. After **Add reverse**, a dashed outline of the reversed change follows the pointer over the clip (it snaps to the end of the original change); click to place it, or press Esc to cancel. The outline turns red where other keys are in the way or the clip is too short. Dropping a diamond onto another replaces the keys there. The other views add one coloured row per animated property below the clips. Click **Keyframe visibility** to open its submenu. **Always** shows dots and diamonds on every keyed clip. **Only when selected** shows them on selected clips. Expanded rows follow the selection by default. Choose **Rows for all clips** to expand them on every keyed clip. **Bars** shows each change as a bar with its curve drawn inside, **Value graph** plots the value over time, and **Speed graph** shows how fast it is changing, so a slow start or an overshoot is visible at a glance. Click a bar or point to select its clip and open it in the Keyframes tab, or right-click it for the keyframe menu; drag a bar to move the change, drag its end diamonds to retime one key, and drag value-graph points up or down to change the value. Press Delete or Backspace after clicking a bar or point to remove it; clips are not affected. Each drag or delete is one undo step, and locked tracks keep their keyframes.

**Clip effects.** Drag a preset from Effects onto a video, image, or title. The outline names the clip under the pointer. Release to apply the preset at the current effect strength for that clip's duration. Undo reverses the drop in one step. Select the asset and open **Effects** in the right panel to adjust or remove the effect. For camera shakes such as Mild Shake, switch **Fill edges** off to move the whole asset and reveal the layers underneath. Drag either end of the purple strip inside the clip to set the first or last affected frame. Click the strip to open the applied preset. Under **Basic**, click the diamond beside a setting such as **Strength**, move the playhead, and change its value to add another keyframe. Under **Mask**, choose a rectangle or ellipse to limit the effect to part of the picture.

For an effect with a **+** button, you can also drop it on empty video-track space or click **+** to create a purple effect clip. It affects everything below it for its duration and can be moved or trimmed. Filters with a **+** button also support both kinds of drop.

**Masks.** In Video > **Mask**, choose Rectangle, Ellipse, Rounded Rectangle, Star or Heart. Adjust the mask's position, size, rotation and (for rounded rectangles) corner radius, or choose **Invert mask** to hide the shape. The mask follows the clip's static position and size. The player previews adjustments as you drag, and releasing the slider records one edit.

Ctrl+click selects multiple clips. With the Selection tool, press on empty lane space and drag to draw a box: every clip the box touches on an unlocked track is selected, across tracks. Hold Ctrl or Shift while starting the box to add to the current selection, and press Escape during the drag to cancel and restore the previous selection. Dragging near the left or right edge scrolls the timeline. A click without dragging still selects the track. Right-click any selected clip to delete the group or ripple delete it. Context menus preserve the selected group and support Escape to dismiss.

A single click previews a title without adding it to the timeline. Use **Add title**, double-click, Ctrl+T, or drag to add. Automatic additions reuse an unlocked title lane and find free space from the playhead; only the first addition needs a new title lane. Selecting a video-track header targets that lane. Dragging a preset honors the specific video lane under the pointer. Locked lanes reject direct drops.

Clips visibly move into the destination lane while the pointer is held down. Linked audio follows the timing on its own lane. Escape cancels a drag; release commits one undoable edit. The local preview does not rewrite project history during the drag.

## Export

**Ctrl+E** opens Export. Choose **Video**, **Audio** or **Image** at the top, type a title and pick the folder with **Save to**. Shrapwill remembers the folder and your other choices.

- **Video** saves MP4, MOV, MKV or WebM. **Encoder** picks H.264 (plays everywhere), H.265 (smaller files) or VP9 (WebM and MKV). **GPU acceleration** encodes on your NVIDIA, Intel or AMD graphics card when it supports the encoder.
- **Audio** saves the timeline's sound alone as MP3, M4A, WAV or FLAC. MP3 and M4A offer three bit rates; WAV and FLAC are lossless.
- **Image** saves the frame at the playhead as PNG or JPG.

If a file with that name is already in the folder, Shrapwill asks before replacing it.

## Export part of the timeline

Right-click the time ruler where the excerpt begins and choose **Set export start here**. Right-click the ruler where it ends and choose **Export from start to here…**. Check the timecodes and duration, then choose **Export**.

To use clip boundaries, select one or more clips, right-click a selected clip, and choose **Export selected clip range…**. The export includes the visible picture and audible tracks from the first selected clip’s start through the last selected clip’s end, including any gaps. **Ctrl+E** exports the full timeline.

## Export part of the timeline

Right-click the time ruler where the excerpt begins and choose **Set export start here**. Right-click the ruler where it ends and choose **Export from start to here…**. Check the timecodes and duration, then choose **Export**.

To use clip boundaries, select one or more clips, right-click a selected clip, and choose **Export selected clip range…**. The export includes the visible picture and audible tracks from the first selected clip’s start through the last selected clip’s end, including any gaps. **Ctrl+E** exports the full timeline.

## Keyboard shortcuts and tool modes

Open the settings gear or press **Ctrl+,**, then choose **Keyboard shortcuts**. There are 50 configurable commands, with up to eight alternate bindings per command. Click an existing shortcut to replace it, or **+** to record another. Ctrl, Alt, Shift, their combinations, function keys, punctuation, and numpad keys are supported; for example **Ctrl+Alt+W** or **Ctrl+Alt+Shift+W**. Conflicting assignments require an explicit Reassign choice. Save commits the changes; Cancel discards them. Individual commands and the entire profile can be reset to defaults. Escape cancels a recording before it closes settings.

The default tools are **V** for Selection and **C** for Razor. Razor clicks cut at the pointer; Shift+click cuts all unlocked tracks at that point. **Ctrl+B** or **Ctrl+`\`** separately splits selected clips at the playhead, or clips under the playhead when nothing is selected; a selection stays on the pieces before the cut. **Ctrl+Shift+B** (**Edit > Split and select right**) splits the same way, then selects the pieces after the cut. Tool buttons show their name and live shortcut on hover or keyboard focus, including after reassignment.

Common defaults:

- File: Ctrl+N new, Ctrl+O open, Ctrl+I import, Ctrl+S save, Ctrl+Shift+S save as, Ctrl+E export.
- Editing: Ctrl+Z undo; Ctrl+Shift+Z or Ctrl+Y redo; Ctrl+C/X/V copy/cut/paste clips; Ctrl+D duplicate; Ctrl+A select all unlocked clips; Backspace delete and leave a gap; Delete, Shift+Backspace or Shift+Delete ripple delete; Shift+[ / Shift+] trim the start or end of the clip under the playhead to the playhead (Alt+[ / Alt+] also work); Ctrl+Shift+[ / Ctrl+Shift+] ripple trim the start or end to the playhead and close the gap. Trims use the selected clips under the playhead, or every clip under the playhead on unlocked tracks when none is selected.
- Playback: Space play/pause, K stop, Left/Right step a frame, Shift+Left/Right step one second, Home/End move to start/end, Up/Down move between edit points.
- Timeline: S snapping, =/− zoom, backslash fit, Ctrl+Alt+V add video track, Ctrl+Alt+A add audio track, Ctrl+Alt+D detach audio, Ctrl+T add a title.

To paste on a particular track, copy or cut a clip, click the destination track's name, and press **Ctrl+V**. Paste uses the playhead position. Titles can go on text or video tracks. With no single track selected, clips paste on their original tracks.

Shortcuts are active only inside Shrapwill and do not intercept typing, text selection, or clipboard operations in text-entry controls. IME composition and AltGr typing are ignored. Windows-reserved combinations are not assignable. Shortcut preferences are saved locally for your Windows/WebView profile and are not embedded in project files. The clip clipboard belongs to the current project; opening or creating another project clears it. Existing `.cutline` projects remain compatible.

## Magnetic timeline

Click **Magnetic** above the timeline or press **P** or **Shift+M**. The bottom video track carries the **MAIN** badge. Enabling the setting closes its existing gaps, including any gap at the start. Ordinary delete, cut, trims, drag moves, adding media, and paste then keep that track gap-free. Main-track inserts and reordering make room for the inserted clips; extending a trim pushes following clips right. A split by itself keeps all content, so it creates no gap until you delete or trim a piece.

Linked audio moves with its video. Unlinked audio, titles, and other video tracks keep their timing; use explicit ripple delete if you intend to ripple all unlocked tracks. Existing intentional overlaps are retained. Locked linked tracks block an edit that would move them, and the whole operation is cancelled. Each edit and its automatic shifts form one undo step. Enabling or disabling the setting is undoable too.

The setting is saved in each project and recovery file. It starts **off** in new and older projects, so opening a previous edit does not rearrange it. Turn it off for intentional gaps. Its shortcut can be changed in Keyboard shortcuts.

The timeline has four independent icon switches. **Magnetic timeline** keeps the main video sequence together. **Connected clips** (the anchor icon) keeps titles, images, sound effects and other clips on other tracks attached to the main-track clip they sit over: when that clip moves, for example when the magnetic timeline closes a gap, they move with it. Clips over a removed clip or a closed gap move to the cut. Locked tracks stay in place, and the edit is refused if connected clips would overlap on their track. It starts off in new and older projects. **Auto Ripple** shifts following unlocked clips when inserting, trimming or deleting and starts off in new and older projects. Inserting or trimming a clip on the main video track ripples every unlocked track. Inserting, pasting or trimming an overlay shifts later clips on its destination track and their linked partners. **Enable timeline snap (S)** attracts clip edges, the playhead and keyframe diamonds to clip boundaries and keyframes while dragging; dragged clips and diamonds also snap to the playhead. Hover an icon to see its name. Invalid overlapping drops on the same track return the clip to its original position; use separate tracks for layered playback or apply an explicit transition.

Ctrl + mouse wheel zooms the timeline. By default it zooms around the playhead; to zoom around the point under your mouse instead, open **Settings › Timeline** and choose **Mouse pointer**. Zooming with the toolbar buttons and keyboard always uses the playhead. Zoom out stops at the project duration plus a small amount of working space. Fit timeline shows this complete range. Right-click a track or clip to find **Add Video Track** and **Add Audio Track**. Select ordinary interface text and press **Ctrl+C** to copy it; clicking a timeline clip returns copying to the clip selection.

Click a filter to compare it in the player. The left side shows the filter and the right side shows the original picture. Drag the vertical divider to reveal more of either side. With the divider focused, Left/Right adjusts it and Home/End shows the complete original/filtered picture. This comparison does not change the project; double-click the filter or use Apply to selected clip to apply it.

## First-release boundaries

The creative library includes titles, filters, video effects, and transitions. Covers show the actual rendered result. Single-click previews without editing; double-click or the player’s Apply button applies a preset.

**Letterbox Bars.** Set the bar height under **Basic**. Turn on **Animate in**
or **Animate out** to show the **Animation** section at the bottom. Set each
enabled slide’s duration there. Click its preset to open a compact picker with
the Keyframes presets and your saved curves. The slide-out finishes on the
last frame of the effect range.

- Windows 10/11 x64; 1080p SDR workflows with 720p preview by default. Video export to MP4, MOV, MKV or WebM (H.264, H.265 or VP9) at the project size, 1080p or 720p, including portrait and square layouts; audio export to MP3, M4A, WAV or FLAC; PNG or JPG stills.
- This is a preview release. Keyframes for properties other than transform, opacity and volume, tracking, nested sequences, multicamera editing, recording, HDR finishing, plugin hosting, and compatibility with other editors' project files are not implemented.
- Live preview allows up to eight simultaneous media/title layers, with at most two upcoming clips preloaded within that budget. Above this, the viewer asks you to hide or mute layers; export includes all enabled layers. The project can contain more than eight tracks or clips overall.
- Generated compatibility previews use 30 fps. Compatible originals can play directly at their native cadence. Projects and exports support the selected frame rate, including 29.97 and 59.94.
- The preview cache has a 10 GB budget and evicts older entries when needed. Evicted media is regenerated on demand as you seek or play. In-progress jobs are protected; if the budget cannot be met, the job reports that the cache is full. Export uses temporary disk space beside the cache and cleans it after completion/cancellation. Source files are never modified.
- Preview uses a bounded media-player pool and GPU textures; undo history is limited to 100 steps and approximately 64 MB. Browser/decoder/GPU memory is measured separately from these application-managed limits.
- Text is rasterized with installed system fonts. Rebuilding titles on a different computer can change typography if fonts differ.
- Hardware encoders appear only after a successful encoding probe. Software encoding is the default. Unsupported or corrupt files report a readable error.
- This installer is unsigned. No code-signing certificate was provided.

## Video, speed, and color controls

**Video → Basic** groups transform and compositing controls. Use the timeline's **Crop and Zoom** tool to crop a clip. Width and
height display as percentages and can be linked or adjusted independently. Flip
horizontally/vertically or rotate in quarter turns. Transform and Compositing
switches bypass their adjustments without erasing them. Position uses project pixels.

Titles, photos and videos share **Motion Presets** and **Keyframe Presets** in the
**Animation** tab. Titles also have **Title Presets**, with **In**, **Out** and **Loop**
choices for text. To move the whole title with Boom, choose **Motion Presets → In → Boom**.
A Combo replaces the In and Out selections. Choosing an In or Out preset replaces the Combo.
Use **Duration (s)** at the bottom of the inspector while browsing. Combo and Keyframe
presets start with the full clip duration. Shortening an animation keeps the clip and its
linked audio in place.

**Speed** has Uniform Speed and Speed Ramping areas. Changes apply when you
release a slider, finish typing, toggle an option, or select a ramp. Reverse,
Ripple Edit, and Maintain Pitch belong to Uniform Speed. Repeated changes use
the original selected range, so 2× followed by 3× produces 3× overall. Trimming
an already processed clip establishes a new range for subsequent speed edits.
Speed changes create local media, preserve original files, and support Undo.

**Color** has Basic, HSL, Curves, Color Wheels, and HDR areas. Basic includes
photographic preset previews and expandable LUT, Color, Light, Adjust, and
Vignette sections, each enabled initially. The switches preserve settings while
bypassing their effects. Presets wrap into rows and scroll vertically. LUT strength
is independent of basic color adjustments. Adjust includes Sharpen; Vignette
includes Amount, Size, Roundness, Feather, Exposure, and Highlight.

HSL swatches choose the color range. Curves includes Master/R/G/B plus Hue vs Sat,
Hue vs Hue, Hue vs Luma, Luma vs Sat, Sat vs Sat, and Sat vs Luma. Drag the five
fixed curve points vertically or use their arrow keys. Color Wheels provides
Shadows, Midtones, and Highlights with RGB inputs and level controls. HDR provides
Black, Dark, Shadow, Light, Highlight, Specular, and Global tone wheels with X/Y
inputs. These are SDR tone adjustments; HDR delivery remains unavailable.
A graph drag creates one Undo step.

The inspector follows your selected Shrapwill accent theme. Voice filters and
characters use distinct SVG illustrations.

## Audio adjustments

Select an audio or video clip and open **Audio** in the properties panel. Choose
**Basic**, **Denoise**, **Voice Filters**, or **Voice Characters** from the tabs at
the top. Switching tabs preserves your settings and does not create an Undo step.

**Basic** includes stereo/mono routing, copying either source channel to both
speakers, swapping channels, sound balance, volume, fades, pitch, and a ten-band
equalizer with presets and custom gains. Fade durations display in seconds.
Click **Setting** next to Equalizer to open the custom bands. Pitch preserves the clip's duration.

**Auto normalize** offers −23, −16, −14 LUFS and a custom target before manual volume changes.
To even out a whole track, right-click it on the timeline and choose **Normalize audio…**.
Shrapwill listens through every clip with audio on the selected tracks and finds the
track's typical level. Loud passages are turned down to it and very quiet passages are
lifted a little (at most 6 dB); audio already near that level, pauses and background noise
are left alone, so a clip with both quiet and loud parts is only changed where it is loud.
The dialog lists what will change in each clip. **Even out** adds the changes as volume
keyframes in one Undo step, so you can adjust them afterwards; it also switches off Auto
normalize on those clips. Silent clips and locked tracks are left unchanged. Enable
**Audio ducking** on a foreground clip to lower other overlapping audio by the
chosen percentage. Fade Duration controls the fade envelope; Fade Position shifts its start time. Linked clips and other foreground clips are excluded. Muting a
foreground track removes its ducking effect.

**Denoise** includes normal noise reduction, wind rumble reduction, hiss removal,
50/60 Hz hum removal, quiet reverb-tail reduction, and de-essing. Each noise tool can be switched off while retaining its intensity. Tail reduction
uses a soft gate; strong settings can also reduce quiet speech. Voice filters
include telephone/radio treatments, echo and room effects, vinyl/phonograph,
megaphone, surround, rotating, trembling, and walkie-talkie. Voice characters
include child, chipmunk, deep, man, woman, husky, robot variants, transformer,
water, helium, evil, and monster. These are local pitch/modulation effects.

Hum removal offers frequency and reduction in dB. Hiss removal provides separate
Noise Volume and Denoise Level controls.

The player shows a brief preparation status when an audio effect changes. Preview
and export use the same processing. Changes save with the project, support Undo,
and respect locked tracks. **Reset audio** clears only the audio settings. Original
media is preserved. AI voice enhancement, vocal removal, cloning, and cloud audio
processing are unavailable.

## Henry, the AI agent

Henry, Shrapwill's AI agent, edits your project from a chat panel. Ask in your own words, for example
"remove the long pauses from the interview" or "add a title at the start". It can do
what you can do in the editor: cut, move and trim clips, add titles, transitions,
filters, effects, stickers and music, change clip properties and keyframes, level
audio, generate captions, import media, and export.

**Turn it on** with the **Built-in agent** switch in **Settings > Henry**. Choose Anthropic Claude, OpenAI, Google
Gemini, or an OpenAI-compatible server (such as Ollama or LM Studio on your
computer), then a model. Shrapwill uses the first key it finds: one you paste (stored
in Windows Credential Manager), your captions service key, or an environment variable
such as `ANTHROPIC_API_KEY`. It shows which one it uses, and a source menu when there
is more than one. The provider's pricing applies. Open the panel with the
robot button in the header or **Ctrl + J**.

- **Keep editing while it works.** Henry edits a copy of your project, so you can keep
  cutting, moving and undoing your own work. **Ctrl + Z** and **Ctrl + Y** only touch
  your edits.
- **Review, then accept.** When Henry has changes, a bar at the top of the editor shows
  how many. **Review** shows the result on the timeline: added and changed clips are
  outlined, removed clips appear as dashed outlines, changed tracks get a dot, and the
  inspector lists what changed on the selected clip with the old values. Editing waits
  while you review; **Back** returns to your project. **Accept** applies all of Henry's
  changes as one undo step; **Discard** drops them. If you changed the same clip,
  your version is kept and the bar lists the changes that were left out.
- **Unreviewed changes** stay waiting: Henry's next request continues them. Leaving
  the project asks first, and they are not kept if Shrapwill closes.
- **It asks first** before saving, exporting, opening or closing projects, and
  changing settings, while **Ask before risky actions** is on under **Permissions**.
- **While it works,** a small status shows who is working, with **Stop**. Changes made
  so far wait for your review.
- **What is sent:** your messages, a summary of the project with file names (not
  folder paths), and the results of the agent's steps. Pictures from the preview and
  new transcripts are sent only if you turn on **See and hear footage**.
  Your media files are never uploaded.
- **Limits:** the agent cannot place puppet pins or draw shape masks, browse your
  folders (give it full file paths), download media or generate new images, video or
  voices. Without footage access it does not know what your pictures show or what
  people say. Results depend on the model; check its work.

### Use Shrapwill from Claude, Codex or Cursor

If you already use an AI app that supports MCP, it can edit in Shrapwill instead of
the built-in chat. In **Settings > Henry**, turn on **Other AI apps**, then click
**Add** next to Claude Desktop, Claude Code, Cursor,
Codex, VS Code (Copilot) or Windsurf and restart that app. For other apps, **Copy
config for another app** gives settings to paste. Shrapwill keeps a backup of each
settings file it changes.

Then ask your AI app, for example "what's in my Shrapwill project?". If Shrapwill is
closed, it opens. Its changes wait for your review like Henry's, saving, exporting,
opening projects and changing settings wait for you to click **Allow** in Shrapwill,
and the status at the top shows which app is working, with **Stop**. The app sees file
names but not folders, and sees or hears your footage only if **See and hear footage**
is on. The **Permissions** card applies to both the built-in agent and other apps. Only one agent edits at a time. Turn the setting off to cut the
connection.

## Text track defaults

Select a text track to change the default styling for new titles and captions.
If the track already contains static titles or captions, choose **Apply to existing**
to give them the same change, or **New titles only** to keep their current styling.
Applying the change preserves each clip's text, timing, speaker and other settings.
Undo restores the track default and affected clips together.

Dragging a static title or caption from another track onto a text track gives it
that track's default styling and position. Its text, timing and speaker stay the
same. Animated title designs keep their own look.

Select **Don’t ask again** to remember either choice across projects. You can
switch back to **Ask each time** under **Settings → Timeline → When text track defaults change**.

## Auto captions

Auto Captions turns the speech in the timeline, or in the selected clips, into
caption clips. Captions appear when a word is spoken and disappear shortly after
the speaker stops. A pause, a new speaker or a finished sentence starts a new caption.
A sentence too long for one caption is divided into even parts, at a comma where
there is one. The end of one sentence never shares a caption with the start of
the next.

Under **Add captions to**, choose a new caption track, an existing text track, or
**A track for each speaker**. With a track for each speaker, Shrapwill asks
**Which track for each speaker?** once the speech is transcribed. Play a sample of
each voice and choose any of your text tracks for it, whatever the track is
called; a track that already has the speaker's name is chosen for you. Their
captions use that track's default text. Choose **New track** for someone without
one: it is named after them, with their caption style as its default. When you name a numbered speaker afterwards, their track is
renamed too; if a text track with that name already exists and is free at those
times, the captions move to it instead.

If new captions would overlap captions that are already on their track, Shrapwill
asks before adding anything. **Replace existing** removes the old captions at
those times, **Keep existing** adds only the new captions that fit around them,
and **Cancel** adds nothing. Titles that are not captions are never removed.

Choose how speech becomes text in **Settings > Captions & speech**:

- **This computer (offline):** the built-in Base model works without an internet
  connection. Small, Medium, Large v3 Turbo and Large v3 are optional downloads
  (about 190 MB to 1.1 GB). They are more accurate, especially for languages
  other than English, but take longer to run. Large v3 Turbo is a good balance.
- **Cloud service:** OpenAI, Groq, Deepgram, ElevenLabs Scribe, AssemblyAI,
  Speechmatics, or any OpenAI-compatible service. Paste your own API key. It is
  stored in Windows Credential Manager. While a cloud service is selected, the
  speech in your audio is uploaded to that service and its pricing applies.
  Deepgram, ElevenLabs Scribe, AssemblyAI and Speechmatics also tell the
  speakers apart, and Shrapwill uses their answer; this is usually more accurate
  than detection on your computer, especially for short lines. With the other
  services and the local model, speaker detection stays on your computer.
  Matching speakers to your saved voices always happens on your computer.
  OpenAI's GPT transcription
  models (gpt-transcribe, recommended) return text without word times, so
  Shrapwill also runs your local speech model on the same audio and gives each
  word the time it was heard there. This takes a little longer than the service
  alone. `whisper-1` returns word times itself.

**Spoken language** is detected automatically, including changes between
languages in one video. Choose a single language only if every speaker uses it.

### Speakers and voice profiles

Shrapwill compares the voices across the whole timeline to work out who is
speaking, even when everyone uses the same mic or game chat. If you know how
many people talk, choose it under **Speakers** before generating; otherwise
leave **Detect automatically**. Very short sounds that cannot be matched to a
voice stay unassigned.

With **Identify speakers with saved voices** turned on, Shrapwill labels each
caption with who is speaking. Voices that match a saved voice profile get that
person's name and caption style automatically. For every other voice, the
Auto Captions panel asks **Who is this?**: play a sample, then confirm the
suggested name, choose a saved voice, or type a new name and choose
**Save voice**. Each answer relabels that speaker's captions in one undoable step
and adds the sample to the voice profile, so recognition improves the more you
confirm. **Skip** leaves the speaker numbered. Unanswered questions are kept until
the project is closed.

When you change who spoke a caption and another text track has that person's
name, the caption moves to their track and takes its default text, provided the
track is unlocked and free at that time. Otherwise it stays where it is.

Correcting who spoke a single caption also teaches: when you give a caption to
a saved voice in the transcript, Shrapwill listens to the audio under that
caption and adds it to their voice profile. Captions with less than a second of
clear speech are too short to learn from.

Voice profiles are stored only on this PC, in Shrapwill's app data, and are
shared by all your projects. Project files keep speaker names but never voice
samples. **Voice Profiles**, in the Auto Captions panel or the Generate captions
dialog, lists every saved voice. Select one to change its caption text in the
same Titles, Video and Animation panel a title has. Once a voice's text differs
from the plain caption style, it also appears in **Titles > Voice Profiles**,
ready to insert or to use as a text track's default. You can also: rename a voice, change its
caption style, forget the samples it has learned, or delete it.

### Transcript

Below the generation controls, **Transcript** lists the captions in time order.
With more than one caption track it starts on **All speakers**, which shows every
track together as one conversation. Click a speaker's name above the list to
say who they are on every track at once: type a new name and choose
**Save voice** to save them as a voice profile from their captions, or pick one
of your saved voices.
The list shows with each caption's time, speaker and text. The caption at
the playhead is highlighted and followed during playback. Click a caption to move
the playhead there and select its clip on the timeline. Edit the text of the
selected caption in place: **Enter** keeps the change, **Shift+Enter** adds a
line, and **Escape** restores it. Choose a different speaker for one caption from
its speaker menu, which lists the speakers in the transcript and your saved voices, or click a speaker name above the list to rename that speaker
on every caption of the track. Every change is a normal timeline edit that
**Undo** reverses, and changes made on the timeline appear in the transcript
immediately. Captions on a locked track are read-only.

Requirements: Windows x64, Node.js 22.12+ (Node 24 was used), stable Rust, Visual Studio C++ Build Tools with the Windows SDK, and Microsoft Edge WebView2. FFmpeg/FFprobe binaries and notices are included in the source package. Rust/npm dependencies are pinned by the lockfiles.

```powershell
npm ci
npm run tauri -- dev
```

Build the installer:

```powershell
npm run tauri -- build
```

The NSIS installer is written under `target/release/bundle/nsis` unless `CARGO_TARGET_DIR` is set. `npm run build` builds the frontend alone; opening that frontend in a browser is a read-only interface preview. Local editing requires the desktop executable.

Run the core and preview tests:

```powershell
cargo test -p cutline-core
npm test
cargo run -p cutline-core --example smoke -- ../qa
cargo run -p cutline-core --example formats -- ../qa
cargo run -p cutline-core --example reference -- ../qa
cargo run -p cutline-core --example timing -- ../qa
```

Native UI test scripts in `scripts/` connect to an explicitly enabled WebView2 debugging endpoint on localhost port 9223; `shortcuts-desktop-test.mjs` uses port 9226 and `magnetic-desktop-test.mjs` uses port 9228, and `tracks-desktop-test.mjs` uses port 9230. `close-desktop-test.mjs` uses port 9233; its save mode expects the native title-bar X to have opened the custom dialog, and its discard mode runs in a fresh isolated profile. This endpoint is not enabled by the shipped app. Set `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223` (or 9226 / 9228 / 9230 for shortcut / magnetic / track checks) only for your own development session. The scripts expect the QA media generated by the examples above. Run shortcut checks in a fresh isolated profile, since the test intentionally changes bindings and edits its test project.

Set `CUTLINE_HOME` to a chosen directory to keep project history, recovery data, and caches in a separate profile. Otherwise, Shrapwill uses Windows' per-user application data/cache locations. Preview quality, layout, and interface preferences are local. Recovery files are written every 30 seconds after edits; choose **Recover** on the launcher after an unexpected exit. A deliberate discard removes the recovery file.

## Structure

- `crates/core`: editing commands, validation, undo, media probing/proxies, title rasterization, shared render descriptions and color LUTs, segmented FFmpeg export, and tests.
- `src-tauri`: local desktop commands, file permissions, background jobs, progress/cancellation, save/recovery, and packaging.
- `src`: thin application composition, state/session hooks, actions/shortcut commands, desktop services, feature views, and ordered feature styles. See `docs/architecture.md` for boundaries and data flow.

The Rust project is authoritative. A drag or slider movement previews locally, then commits one editing command. The normalized render description feeds both preview and export; titles and color lookup tables share the same generated representation. Export works from a project snapshot and replaces the destination only after success. Media tools accept local file protocols only and are launched without a shell.

Third-party notices and the verified FFmpeg build checksum are in `src-tauri/notices`. Shrapwill's original source is offered under the MIT license; independent bundled tools retain their own licenses.

## Validation notes

Version 0.4.4 native checks pass for full-lane selection, Ctrl lane selection, header padding, unchanged playhead/history during selection, controls retaining their actions, and the empty-project drop hint, alongside the existing track/clip deletion, titles, and live-drag checks. The exported icon fills 24×24 and 32×32 pixels at those sizes, compared with 22×23 and 30×30 before.

Version 0.4.1 was checked using the actual Windows title-bar X in an isolated profile. The original permission failure was reproduced before the fix. The custom dialog passed Keep editing, Escape, focus containment, duplicate-request handling, new-project cancellation, failed-save protection, Save changes with full process exit, and Discard changes without altering the saved test project. A clean saved-project X also exited the process. Discard removed its recovery file.

Version 0.4.0 was tested from the bundled F: drive copy. Native checks cover Ctrl track selection, track and clip context deletion, one-step undo, locked track protection, title browsing without insertion, explicit and double-click additions, title lane reuse, live vertical dragging before commit, a single commit on release, Escape cancellation, and preset drops into the chosen lane. Shortcut and magnetic timeline native checks also pass on this build.

The 0.3.0 magnetic timeline checks cover immediate gap removal, ordinary delete, linked audio, untouched overlay timing, one-step undo/redo, pointer trimming, razor cuts, insertion without overwriting neighbors, disabling/re-enabling, save/reopen, custom shortcuts, and the 1366×768 layout in the installed Windows app.

Version 0.4.0 passes 27 Rust unit tests and 25 frontend tests (14 shortcut tests, seven live-gesture tests, and four preview math tests). Native checks against the installed application cover tool selection, razor cuts with linked audio, tooltip updates, multi-modifier assignments, conflict handling, alternative bindings, reset, persistence, text-entry protection, clip clipboard operations, undo/redo, and the settings layout at 1366×768.

The underlying media workflow was previously checked with real media and automated interactions against the installed Windows app. Checks cover timeline dragging/trimming, linked edits, save/recovery, missing-media relinking, cancellation, cache regeneration, rotated portrait footage, VFR input, and fractional frame rates. A stress test preserves 100 consecutive one-frame cuts at 29.97 fps. Sampled preview/export comparisons averaged roughly 1–3 RGB levels of difference, and the audio timing check passed.

On this host, the ten-minute, 100-clip reference project peaked near 584 MB of summed app/WebView working sets, and browser input-to-paint p95 was 72 ms. Cold idle was about 383 MB, above the initial 350 MB engineering target. The working-set sum can count shared pages more than once. These are short local measurements, not guarantees on other hardware or a long-session leak certification. The installer was tested in an isolated profile with the app's PATH limited to Windows directories; a separate clean Windows VM was not available.

Imports add files after a quick metadata check; thumbnails, waveforms, and any necessary compatibility copies prepare in the background. Common supported originals can be used immediately without a full-length conversion. Rebuilding/changing preview quality can still generate a resized compatibility copy.

## Animate a photo with Puppet

Select a photo clip on the timeline and open **Puppet** in the right inspector.
Click **Expand pin editor** for a larger workspace. Select **Body** or **Hand**,
choose **Basic** or **Detailed**, then click **Find pins**. Review the proposed
points on the photo and choose **Use pins**. On a photo with an existing rig,
**Replace pins** applies the new set as one undoable change.

Click the photo to add your own pins or drag a pin to move it. Arrow keys nudge
a focused pin, and Shift increases the step. A square marks a fixed pin. Round
pins move, and the dashed circle shows the selected pin’s influence radius.
Use zero travel to pin the background or the base of a limb. Negative travel
moves a pin in the opposite direction.

Choose **Sway** or **Bob**, then use **Preview motion** to watch the loop.
The eye button hides the guides. **Play from clip start** shows the motion in
the timeline composition. The warp affects nearby background pixels in a flat
photo, so a transparent cutout gives the most separation. Detection handles
one body or hand per pass. Cropped or overlapping features can produce
uncertain suggestions. Adjust or remove individual pins as needed.
