import { describe, expect, it } from 'vitest';
import { defaults, type Clip, type MediaAsset, type Snapshot } from '../../types';
import { silences } from './capabilities/audio';
import { readList, readNumber, readObject } from './capabilities/schema';
import { searchCatalog } from './catalog';
import { describeChanges } from './changes';
import { activity, applyEvent, groupSteps, withProgress, type ChatItem } from './conversation';
import { parseInline, parseMarkdown } from './replyFormat';
import { stepLabel } from './stepLabels';
import { clipDetails, projectOverview } from './summarize';

function clip(id: string, start: number, extra: Partial<Clip> = {}): Clip {
  return {
    id,
    mediaId: 'm1',
    name: `Clip ${id}`,
    start,
    duration: 30,
    sourceIn: 0,
    link: null,
    audioEnabled: true,
    props: { ...defaults },
    title: null,
    transition: null,
    ...extra,
  };
}

const asset: MediaAsset = {
  id: 'm1',
  path: 'C:\\Users\\someone\\Videos\\holiday.mp4',
  name: 'holiday.mp4',
  kind: 'video',
  duration: 10,
  width: 1920,
  height: 1080,
  hasAudio: true,
  previewPath: null,
  thumbnailPath: null,
  waveform: [],
  missing: false,
};

function snapshot(clips: Clip[], revision = 1): Snapshot {
  return {
    project: {
      version: 1,
      magneticTimeline: true,
      id: 'p1',
      name: 'Holiday',
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      assets: [asset],
      tracks: [
        {
          id: 't1',
          name: 'Video',
          kind: 'video',
          locked: false,
          muted: false,
          visible: true,
          clips,
        },
      ],
    },
    path: 'D:\\Projects\\private\\holiday.cutline',
    dirty: true,
    revision,
    canUndo: true,
    canRedo: false,
    canPaste: false,
    render: null,
  };
}

const view = (snap: Snapshot) => ({
  snap,
  selected: [],
  selectedTracks: [],
  frame: 15,
  playing: false,
});

describe('project overview', () => {
  it('describes the project without folder paths', () => {
    const text = JSON.stringify(projectOverview(view(snapshot([clip('a', 0)]))));
    expect(text).toContain('holiday.mp4');
    expect(text).toContain('holiday.cutline');
    expect(text).not.toMatch(/Users|Projects|private/);
  });

  it('lists only changed properties and converts frames to seconds', () => {
    const changed = clip('a', 30, { props: { ...defaults, opacity: 0.5 } });
    const overview = projectOverview(view(snapshot([changed])));
    expect(overview.tracks[0].clips[0]).toMatchObject({ seconds: [1, 2], changed: ['opacity'] });
    expect(clipDetails(snapshot([changed]), 'a')?.properties).toEqual({ opacity: 0.5 });
  });
});

describe('describeChanges', () => {
  it('reports added, removed and changed clips', () => {
    const before = snapshot([clip('a', 0), clip('b', 30)]);
    const after = snapshot([clip('a', 10), clip('c', 60)], 2);
    expect(describeChanges(before, after)).toEqual({
      addedClips: [{ id: 'c', name: 'Clip c', track: 't1', start: 60, duration: 30 }],
      removedClips: ['b'],
      changedClips: [{ id: 'a', name: 'Clip a', track: 't1', start: 10, duration: 30 }],
    });
  });
});

describe('find silences', () => {
  it('finds quiet stretches long enough to matter', () => {
    // 10 peaks per second for 3 seconds: loud, quiet for a second, loud.
    const waveform = [...Array(10).fill(0.8), ...Array(10).fill(0.001), ...Array(10).fill(0.8)];
    const media = { ...asset, duration: 3, waveform };
    const talk = clip('a', 100, { duration: 90 });
    const found = silences(talk, media, { fps: 30, threshold: -40, minSeconds: 0.5 });
    expect(found).toHaveLength(1);
    const [from, to] = found[0];
    expect(from).toBeGreaterThanOrEqual(129);
    expect(from).toBeLessThanOrEqual(131);
    expect(to - from).toBeGreaterThanOrEqual(28);
    expect(silences(talk, media, { fps: 30, threshold: -40, minSeconds: 2 })).toEqual([]);
  });
});

describe('chat items', () => {
  it('streams text, then shows steps and their results', () => {
    let items: ChatItem[] = [];
    items = applyEvent(items, { kind: 'text', text: 'Cutting ' });
    items = applyEvent(items, { kind: 'text', text: 'now.' });
    items = applyEvent(items, {
      kind: 'reply',
      message: { role: 'assistant', parts: [{ type: 'text', text: 'Cutting now.' }] },
    });
    items = applyEvent(items, {
      kind: 'step',
      id: 's1',
      name: 'apply_edits',
      input: { edits: [{}, {}] },
    });
    items = withProgress(items, 'Exporting 40%');
    expect(items[1]).toMatchObject({
      label: 'Editing the timeline: 2 edits',
      status: 'running',
      progress: 'Exporting 40%',
    });
    items = applyEvent(items, { kind: 'stepDone', id: 's1', result: 'ok', isError: false });
    expect(items).toMatchObject([
      { kind: 'assistant', text: 'Cutting now.', streaming: false },
      { kind: 'step', status: 'done', detail: 'ok', label: 'Edited the timeline: 2 edits' },
    ]);
  });

  it('shows declined and waiting steps, and groups steps between messages', () => {
    let items: ChatItem[] = [{ kind: 'user', id: 'u', text: 'Export it' }];
    items = applyEvent(items, { kind: 'step', id: 'a', name: 'get_project_overview', input: {} });
    items = applyEvent(items, { kind: 'step', id: 'b', name: 'export_video', input: {} });
    items = withProgress(items, 'waiting for you', true);
    expect(activity(items, '', true)).toBe('Waiting for you');
    expect(items[2]).toMatchObject({ status: 'waiting' });
    items = applyEvent(items, {
      kind: 'stepDone',
      id: 'b',
      result: 'declined',
      isError: true,
      declined: true,
    });
    expect(items[2]).toMatchObject({ status: 'declined', label: 'Exported the video' });
    const groups = groupSteps(items);
    expect(groups.map((group) => group.kind)).toEqual(['user', 'steps']);
    expect(activity([], 'Adding a title…', false)).toBe('Adding a title…');
  });

  it('labels steps in plain words', () => {
    expect(stepLabel('run_action', { action: 'ripple_delete' })).toBe(
      'Ran a command: ripple delete',
    );
    expect(stepLabel('level_audio', {}, false)).toBe('Levelling audio');
    expect(stepLabel('some_new_tool', {})).toBe('Some new tool');
  });
});

describe('reply formatting', () => {
  it('reads bold, italic and code without HTML', () => {
    expect(parseInline('Trim **Beach walk** to `2 s`, *gently* <b>')).toEqual([
      { kind: 'text', text: 'Trim ' },
      { kind: 'bold', text: 'Beach walk' },
      { kind: 'text', text: ' to ' },
      { kind: 'code', text: '2 s' },
      { kind: 'text', text: ', ' },
      { kind: 'italic', text: 'gently' },
      { kind: 'text', text: ' <b>' },
    ]);
  });

  it('reads paragraphs, lists, headings and unfinished code blocks', () => {
    const reply = ['## Done', 'I changed:', '', '- one', '- two', '', '1. first', '```', 'code'];
    const blocks = parseMarkdown(reply.join('\n'));
    expect(blocks.map((block) => block.kind)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'code',
    ]);
    expect(blocks[2]).toMatchObject({
      ordered: false,
      items: [[{ text: 'one' }], [{ text: 'two' }]],
    });
    expect(blocks[4]).toEqual({ kind: 'code', text: 'code' });
  });
});

describe('tool input readers', () => {
  it('accepts lists and objects sent as JSON text', () => {
    expect(readList({ edits: '[{"type":"split"}]' }, 'edits')).toEqual([{ type: 'split' }]);
    expect(readObject({ patch: '{"opacity":0.5}' }, 'patch')).toEqual({ opacity: 0.5 });
    expect(readNumber({ frame: '12' }, 'frame')).toBe(12);
    expect(() => readNumber({ frame: 'soon' }, 'frame')).toThrow(/must be a number/);
  });
});

describe('catalog', () => {
  it('finds transitions by every word of the query', async () => {
    const { items } = await searchCatalog('transitions', 'wipe left');
    expect(items.map((item) => item.id)).toContain('wipe_left');
    expect(items.every((item) => /wipe/i.test(item.name))).toBe(true);
  });
});
