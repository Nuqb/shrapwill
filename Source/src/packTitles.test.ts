import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionContext } from './app/actions/types';

const responses = new Map<string, unknown>();
const calls: { command: string; args: Record<string, unknown> }[] = [];
vi.mock('./services/desktop/client', () => ({
  desktop: true,
  assetUrl: (path: string) => 'asset://' + path,
  call: async (command: string, args: Record<string, unknown> = {}) => {
    calls.push({ command, args });
    const response = responses.get(command);
    return typeof response === 'function' ? response(args) : response;
  },
}));
const pack = await import('./services/desktop/contentPack');
const titles = await import('./features/library/packTitles');
const { addTitle } = await import('./app/actions/media');
const { previewTitle } = await import('./app/actions/titlePreview');

const template = {
  version: 1,
  canvas: { width: 1920, height: 1080, fps: 25 },
  duration: 3,
  layers: [
    {
      kind: 'text',
      start: 0,
      end: 3,
      runs: [{ text: 'Hi', fontFamily: 'A', fontSize: 90, color: '#ffffff' }],
    },
  ],
};
const entries = [
  { id: 'ready', name: 'Ready', template, support: { status: 'ready', reasons: [] } },
  {
    id: 'blocked',
    name: 'Blocked',
    support: { status: 'unsupported', reasons: ['vector animation layer'] },
  },
  { id: 'broken', name: 'Broken', support: { status: 'ready', reasons: [] } },
  { name: 'No id', template, support: { status: 'ready', reasons: [] } },
];

function context() {
  const edits: Record<string, unknown>[] = [];
  const project = { tracks: [] };
  const ctx = {
    frame: 30,
    setFrame: vi.fn(),
    setPlaying: vi.fn(),
    setSource: vi.fn(),
    setTitlePreset: vi.fn(),
    selectClips: vi.fn(),
    notify: vi.fn(),
    selectedTracks: [],
    p: project,
    ref: { current: { snap: { project } } },
    edit: async (edit: Record<string, unknown>) => {
      edits.push(edit);
      return undefined;
    },
  };
  return { ctx: ctx as unknown as ActionContext, edits };
}

beforeEach(async () => {
  calls.length = 0;
  responses.clear();
  responses.set('content_pack_status', { root: 'P', available: true, source: 'default' });
  responses.set('content_manifest', ({ kind }: { kind: string }) =>
    kind === 'titles' ? { version: 1, entries } : null,
  );
  responses.set('content_fonts', []);
  await pack.reloadContentPack();
});

describe('content pack titles', () => {
  it('lists only well-formed entries and keeps unsupported ones with their reason', () => {
    const listed = titles.packTitles();
    expect(listed.map((title) => title.id)).toEqual(['ready', 'blocked']);
    expect(titles.packTitleNotice(listed[1])).toBe('Unavailable: vector animation layer.');
    expect(titles.packTitleNotice(listed[0])).toBeUndefined();
  });

  it('adds a pack title as one template edit and refuses unavailable designs', async () => {
    const { ctx, edits } = context();
    await addTitle(ctx, titles.packTitleStyle('ready'), 12, 'track-1');
    expect(edits).toEqual([
      { type: 'add_template_title', track_id: 'track-1', start: 12, template },
    ]);
    await addTitle(ctx, titles.packTitleStyle('blocked'));
    expect(edits).toHaveLength(1);
    expect(ctx.notify).toHaveBeenCalledWith('This title is not available.');
    await addTitle(ctx, 'neon', 5, 'track-1');
    expect(edits[1]).toEqual({ type: 'add_title', track_id: 'track-1', start: 5, style: 'neon' });
  });

  it('previews a pack title with its template', async () => {
    responses.set('preview_title', {
      width: 1920,
      height: 1080,
      fps: { num: 25, den: 1 },
      duration: 75,
      clips: [],
    });
    const { ctx } = context();
    await previewTitle(ctx, titles.packTitleStyle('ready'));
    const call = calls.find((item) => item.command === 'preview_title');
    expect(call?.args).toEqual({ style: 'pack:ready', template });
    expect(ctx.setTitlePreset).toHaveBeenCalledWith('pack:ready');
  });
});
