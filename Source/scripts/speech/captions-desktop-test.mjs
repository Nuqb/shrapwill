import { chromium, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { debugUrl, qaDir, sourceRoot } from '../test-support/paths.mjs';

const fixtures = fs.mkdtempSync(path.join(qaDir, 'caption-fixtures-'));
const powershell = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$available = @(
  foreach ($candidate in $voice.GetInstalledVoices()) {
    try {
      $voice.SelectVoice($candidate.VoiceInfo.Name)
      $voice.Voice.Name
    } catch { }
  }
)
if ($available.Count -lt 2) { throw 'Two selectable Windows speech synthesizer voices are required.' }
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,'Sixteen','Mono')
$texts = @(
  'The first speaker welcomes everyone to a local recording. Captions appear in the editor and can be changed before export.',
  'The second speaker reads a different sentence. Each speaker can have a different color and font.',
  'Welcome back to another local recording. My captions should use the same color after my voice is confirmed.'
)
for ($index = 0; $index -lt $texts.Count; $index++) {
  $voice.SelectVoice($available[$index % 2])
  $voice.SetOutputToWaveFile((Join-Path $env:SHRAPWILL_CAPTION_FIXTURES "speech-$index.wav"),$format)
  $voice.Speak($texts[$index])
  $voice.SetOutputToNull()
}
$voice.Dispose()
`;
execFileSync('powershell.exe', ['-NoProfile', '-Command', powershell], {
  env: { ...process.env, SHRAPWILL_CAPTION_FIXTURES: fixtures },
  stdio: 'inherit',
  windowsHide: true,
});
const ffmpeg = path.join(sourceRoot, 'src-tauri', 'binaries', 'ffmpeg-x86_64-pc-windows-msvc.exe');
const silence = path.join(fixtures, 'silence.wav');
execFileSync(
  ffmpeg,
  ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '2', silence],
  { windowsHide: true },
);
const browser = await chromium.connectOverCDP(debugUrl());
const context = browser.contexts()[0];
const page = context.pages()[0];
const call = (cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args });
const snapshot = async () => (await call('startup')).snapshot;
const mediaPath = (index) => path.join(fixtures, `speech-${index}.wav`);
const digest = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const initial = digest(mediaPath(0));
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

async function newProject(name) {
  return call('new_project', { name, width: 640, height: 360, fps: { num: 30, den: 1 } });
}

async function insert(file, start = 0) {
  const id = await call('import_media_now', { path: file, quality: 360 });
  const audio = (await snapshot()).project.tracks.find((track) => track.kind === 'audio');
  const result = await call('edit', {
    operation: { type: 'add_clip', media_id: id, track_id: audio.id, start },
  });
  return result.project.tracks
    .find((track) => track.id === audio.id)
    .clips.find((clip) => clip.mediaId === id);
}

async function draft(selection = []) {
  const generation = await call('start_captions', { selection, identify: true });
  let result;
  await expect
    .poll(
      async () => {
        result = await call('caption_draft', { token: generation.token }).catch(() => null);
        return Boolean(result);
      },
      { timeout: 90_000 },
    )
    .toBe(true);
  expect(JSON.stringify(result)).not.toContain('"vector"');
  return { ...generation, ...result };
}

await page.getByRole('button', { name: 'New project', exact: true }).click();
await page.getByLabel('Project name', { exact: true }).fill('Caption test');
await page.getByRole('button', { name: 'Create project', exact: true }).click();
const first = await insert(mediaPath(0), 30);
await insert(mediaPath(1), first.start + first.duration + 12);
await context.setOffline(true);
await page.getByRole('button', { name: 'Titles', exact: true }).click();
await page.getByRole('button', { name: 'Auto Captions', exact: true }).click();
const launch = page.getByRole('button', { name: 'Generate captions', exact: true });
const setup = page.getByRole('dialog', { name: 'Generate captions', exact: true });
const transcript = page.getByRole('region', { name: 'Transcript' });
await expect(transcript).toHaveCount(0);
await expect(page.getByLabel('Generate from')).toHaveCount(0);
await page.getByRole('region', { name: 'Auto Captions' }).screenshot({
  path: path.join(fixtures, 'auto-captions.png'),
  animations: 'disabled',
});
await launch.click();
await expect(setup.getByLabel('Generate from')).toHaveValue('timeline');
await setup.getByRole('button', { name: 'Change speech-to-text provider' }).click();
await page
  .getByRole('dialog', { name: 'Captions & speech' })
  .getByRole('button', { name: /close/i })
  .click();
await expect(setup).toBeVisible();
await setup.screenshot({ path: path.join(fixtures, 'caption-setup.png'), animations: 'disabled' });
const speakers = setup.getByRole('combobox', { name: /^Speakers/ });
await speakers.selectOption('2');
await setup.getByRole('button', { name: 'Voice Profiles' }).click();
await page.getByRole('dialog', { name: 'Voice Profiles' }).press('Escape');
await expect(speakers).toHaveValue('2');
await setup.getByRole('button', { name: 'Cancel', exact: true }).click();
await expect(launch).toBeFocused();
await expect(transcript).toHaveCount(0);
await launch.click();
await speakers.selectOption('auto');
await setup.getByRole('button', { name: 'Generate', exact: true }).click();
await expect(setup).toHaveCount(0);
const captionTrack = async () =>
  (await snapshot()).project.tracks.find((track) => track.name === 'Captions');
await expect
  .poll(async () => (await captionTrack())?.clips.length ?? 0, { timeout: 90000 })
  .toBeGreaterThan(0);
await expect(page.getByRole('dialog', { name: 'Review captions' })).toHaveCount(0);
const track = await captionTrack();
await expect(transcript.getByLabel('Caption text').first()).toBeVisible();
const cues = track.clips;
expect(cues[0].start).toBeGreaterThanOrEqual(30);
expect(
  cues.every((clip) => clip.title.color === '#ffffff' && !clip.title.format?.background?.enabled),
).toBe(true);
const row = page.locator('[data-track="' + track.id + '"]');
await expect(row).toHaveCSS('height', '38px');
const resize = row.getByRole('separator');
const handle = await resize.boundingBox();
await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
await page.mouse.down();
await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 4);
await page.mouse.up();
await expect(row).toHaveCSS('height', '42px');
await call('edit', {
  operation: { type: 'set_title', id: cues[0].id, title: { ...cues[0].title, color: '#ffc400' } },
});
await row.locator('[data-clip-id="' + cues[0].id + '"]').click();
await page.getByRole('button', { name: 'Save Caption Style' }).click();
await page.getByLabel('Preset name', { exact: true }).fill('Gold dialogue');
await page
  .getByRole('dialog', { name: 'Save caption style' })
  .getByRole('button', { name: 'Save', exact: true })
  .click();
await expect(
  page.getByLabel('Saved caption styles').locator('option', { hasText: 'Gold dialogue' }),
).toHaveCount(1);
await page.getByRole('button', { name: 'Apply style to all captions on track' }).click();
await expect
  .poll(async () => (await captionTrack()).clips.every((clip) => clip.title.color === '#ffc400'))
  .toBe(true);
expect((await captionTrack()).clips.map((clip) => clip.title.text)).toEqual(
  cues.map((clip) => clip.title.text),
);
expect((await captionTrack()).clips.every((clip) => clip.title.color === '#ffc400')).toBe(true);
const voices = await call('caption_voices');
const firstVoice = cues
  .map((cue) => voices.find((voice) => voice.id === cue.title.caption.id))
  .find(Boolean);
expect(firstVoice).toBeTruthy();
await call('name_caption_voice', {
  speaker: firstVoice.id,
  trackId: track.id,
  answer: { type: 'new', name: 'First voice' },
});
await call('history', { direction: 'undo' });
await call('history', { direction: 'undo' });
await call('history', { direction: 'undo' });
const srt = path.join(fixtures, 'captions.srt');
await call('export_srt', { path: srt });
expect(fs.readFileSync(srt, 'utf8')).toContain(cues[0].title.text.trim());
const video = path.join(fixtures, 'captions.mp4');
await call('start_export', {
  path: video,
  settings: { width: 640, height: 360, quality: 'draft', encoder: 'software' },
});
await expect(page.getByText('Your video has been exported.', { exact: true })).toBeVisible({
  timeout: 90_000,
});
expect(fs.statSync(video).size).toBeGreaterThan(1_000);
const captionFrame = (cues[0].start + (cues[0].duration - 1) / 2) / 30;
const pixels = execFileSync(
  ffmpeg,
  [
    '-v',
    'error',
    '-ss',
    String(captionFrame),
    '-i',
    video,
    '-frames:v',
    '1',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    '-',
  ],
  { windowsHide: true },
);
expect(pixels.some((channel) => channel > 100)).toBe(true);
expect(digest(mediaPath(0))).toBe(initial);
await call('history', { direction: 'undo' });
expect((await snapshot()).project.tracks.some((track) => track.name === 'Captions')).toBe(false);
await expect(transcript).toHaveCount(0);
await call('history', { direction: 'redo' });
await expect(transcript).toBeVisible();
expect(
  (await snapshot()).project.tracks.find((track) => track.name === 'Captions').clips,
).toHaveLength(cues.length);

await page
  .getByRole('navigation', { name: 'Titles categories' })
  .getByRole('button', { name: 'All', exact: true })
  .click();
await page.getByPlaceholder('Search presets').fill('Neon');
await page.locator('.title-preset.neon').dblclick();
await page.getByPlaceholder('Search presets').fill('');
await page.getByRole('button', { name: 'Save as Custom Title' }).click();
await page.getByLabel('Preset name', { exact: true }).fill('Recurring intro');
await page.getByRole('checkbox', { name: /Include current text/ }).uncheck();
await page
  .getByRole('dialog', { name: 'Save custom title' })
  .getByRole('button', { name: 'Save', exact: true })
  .click();
await expect(page.getByText('Preset saved.', { exact: true })).toBeVisible();
await newProject('Next caption project');
await page.getByRole('button', { name: 'Custom Titles', exact: true }).click();
await expect(page.getByText('Recurring intro', { exact: true })).toBeVisible();
await expect(page.locator('.caption-preset-card .preset-art')).toHaveText('Example text');
await page.getByRole('button', { name: 'Actions for Recurring intro' }).click();
await page.getByRole('button', { name: 'Insert', exact: true }).click();
await expect
  .poll(async () =>
    (await snapshot()).project.tracks
      .flatMap((track) => track.clips)
      .some((clip) => clip.title?.style === 'neon' && clip.title.text === 'Example text'),
  )
  .toBe(true);
const recurring = await insert(mediaPath(2), 90);
await call('edit', { operation: { type: 'trim', id: recurring.id, edge: 'left', frame: 100 } });
const next = await draft([recurring.id]);
expect(next.lines[0].start).toBeGreaterThanOrEqual(100);
expect(next.speakers.some((speaker) => speaker.name === 'First voice')).toBe(true);
const library = await call('title_library');
expect(library.profiles[0].style.title.color).toBe('#ffc400');
expect(JSON.stringify(library)).not.toContain('"vector"');
await call('edit_title_library', {
  operation: { type: 'delete_profile', id: library.profiles[0].id },
});
expect(
  (await call('caption_draft', { token: next.token })).speakers.every(
    (speaker) => speaker.name !== 'First voice',
  ),
).toBe(true);
await call('retime_clip', {
  id: recurring.id,
  options: { rate: 1.25, reverse: false, maintainPitch: true, points: [] },
  ripple: false,
});
await expect(call('apply_captions', { token: next.token, cues: [] })).rejects.toThrow(
  'The timeline audio changed.',
);
const retimed = await draft([recurring.id]);
expect(retimed.lines[0].start).toBeGreaterThanOrEqual(100);
await newProject('Silence test');
await expect(call('caption_draft', { token: next.token })).rejects.toThrow('no longer available');
const muted = await insert(silence);
expect((await draft([muted.id])).lines).toHaveLength(0);
const audible = await insert(mediaPath(0), muted.duration + 12);
const audioTrack = (await snapshot()).project.tracks.find((track) =>
  track.clips.some((clip) => clip.id === audible.id),
);
const cancelled = await call('start_captions', { selection: [audible.id] });
await call('cancel_job', { id: cancelled.job });
await call('discard_captions', { token: cancelled.token });
await expect(call('caption_draft', { token: cancelled.token })).rejects.toThrow(
  'no longer available',
);
await call('edit', { operation: { type: 'set_track', id: audioTrack.id, muted: true } });
expect((await draft()).lines).toHaveLength(0);
expect(errors).toEqual([]);
await context.setOffline(false);
await browser.close();
console.log(
  'Offline caption generation, review, speaker profiles, SRT, undo/redo, and silence passed.',
);
