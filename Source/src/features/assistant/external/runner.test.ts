import { describe, expect, it, vi } from 'vitest';
import type { AssistantSettings } from '../../../services/desktop/assistant';
import type { McpRequest, McpResult } from '../../../services/desktop/mcp';
import { claimAgent, releaseAgent, type Activity } from '../activity';
import type { AgentContext } from '../capabilities/types';
import { DECLINED } from '../tools/execute';
import { BUSY, createRunner, STOPPED, type RunnerDeps } from './runner';

const settings = {
  externalApps: true,
  allowFootage: false,
  confirmRisky: true,
} as AssistantSettings;

const request = (tool: string, input: unknown = {}, key = tool): McpRequest => ({
  key,
  tool,
  input,
  client: 'Claude',
});

function setup(overrides: Partial<RunnerDeps> = {}) {
  const replies = new Map<string, McpResult>();
  const begun: string[] = [];
  const deps: RunnerDeps = {
    settings: async () => settings,
    context: (_request, signal) => ({ signal, progress: () => {} }) as unknown as AgentContext,
    confirm: async () => false,
    reply: async (key, result) => void replies.set(key, result),
    begin: async (request) => void begun.push(request.tool),
    showEditor: vi.fn(),
    ...overrides,
  };
  return { runner: createRunner(deps), replies, begun, deps };
}

describe('calls from outside AI apps', () => {
  it('runs a tool and answers, without a draft for reading the manual', async () => {
    const { runner, replies, begun, deps } = setup();
    await runner.enqueue(request('read_manual', { topic: 'concepts' }));
    expect(replies.get('read_manual')?.isError).toBe(false);
    expect(replies.get('read_manual')?.text.length).toBeGreaterThan(200);
    expect(begun).toEqual([]);
    expect(deps.showEditor).not.toHaveBeenCalled();
  });

  it('asks the user before risky steps and reports a denial', async () => {
    const confirm = vi.fn(async () => false);
    const { runner, replies, deps, begun } = setup({ confirm });
    await runner.enqueue(request('export_video', { path: 'C:/out.mp4' }));
    expect(begun).toEqual(['export_video']);
    expect(confirm).toHaveBeenCalledOnce();
    expect(replies.get('export_video')).toMatchObject({ isError: true, text: DECLINED });
    expect(deps.showEditor).toHaveBeenCalled();
  });

  it('does not offer chat-only tools or unknown ones', async () => {
    const { runner, replies } = setup();
    await runner.enqueue(request('ask_user', { question: 'Which?' }));
    expect(replies.get('ask_user')?.isError).toBe(true);
  });

  it('refuses while the built-in agent works', async () => {
    const chat: Activity = { kind: 'chat', stop: () => {} };
    claimAgent(chat);
    const { runner, replies, begun } = setup();
    await runner.enqueue(request('get_project_overview'));
    releaseAgent(chat);
    expect(replies.get('get_project_overview')).toMatchObject({ isError: true, text: BUSY });
    expect(begun).toEqual([]);
  });

  it('refuses when the user turned the connection off', async () => {
    const { runner, replies } = setup({
      settings: async () => ({ ...settings, externalApps: false }),
    });
    await runner.enqueue(request('read_manual', { topic: 'concepts' }));
    expect(replies.get('read_manual')?.text).toMatch(/turned off/);
  });

  it('stops a call waiting for approval when the AI app cancels it', async () => {
    const confirm: RunnerDeps['confirm'] = (_r, _c, _i, signal) =>
      new Promise((resolve) => signal.addEventListener('abort', () => resolve(false)));
    const { runner, replies, begun } = setup({ confirm });
    const done = runner.enqueue(request('export_video', { path: 'C:/out.mp4' }));
    await vi.waitFor(() => expect(begun).toEqual(['export_video']));
    runner.cancel('export_video');
    await done;
    expect(replies.get('export_video')).toMatchObject({ isError: true, text: STOPPED });
  });

  it('runs calls one at a time in order', async () => {
    const order: string[] = [];
    const { runner } = setup({
      reply: async (key) => void order.push(key),
    });
    void runner.enqueue(request('read_manual', { topic: 'concepts' }, 'first'));
    await runner.enqueue(request('read_manual', { topic: 'limits' }, 'second'));
    expect(order).toEqual(['first', 'second']);
  });
});
