import { describe, expect, it, vi } from 'vitest';
import type { Message, Reply } from '../../../services/desktop/assistant';
import type { AgentContext, Capability } from '../capabilities/types';
import { runAgent, withUserText, type LoopDeps } from './runAgent';

const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
const say = (text: string): Reply => ({
  message: { role: 'assistant', parts: [{ type: 'text', text }] },
  stop: 'end',
  usage,
});
const call = (name: string, input: unknown, id = `call-${name}`): Reply => ({
  message: { role: 'assistant', parts: [{ type: 'toolCall', id, name, input }] },
  stop: 'tools',
  usage,
});

function tool(name: string, run = vi.fn(async () => 'ok'), risk: Capability['risk'] = 'safe') {
  return {
    name,
    domain: 'editing',
    description: 'A test tool used by the loop tests only.',
    schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    risk,
    run,
  } satisfies Capability;
}

function setup(replies: (Reply | Error)[], overrides: Partial<LoopDeps> = {}) {
  const controller = new AbortController();
  const sent: Message[][] = [];
  const deps: LoopDeps = {
    send: vi.fn(async (request) => {
      sent.push(request.messages);
      const next = replies.shift();
      if (!next) throw Error('No more replies');
      if (next instanceof Error) throw next;
      return next;
    }),
    cancel: vi.fn(async () => {}),
    tools: [],
    context: { signal: controller.signal } as AgentContext,
    confirm: vi.fn(async () => true),
    system: 'test',
    maxSteps: 10,
    confirmRisky: true,
    onEvent: () => {},
    newId: () => 'request',
    ...overrides,
  };
  return { deps, sent, controller };
}

const results = (messages: Message[]) =>
  messages.flatMap((m) => m.parts).filter((p) => p.type === 'toolResult');

describe('runAgent', () => {
  it('answers in one step', async () => {
    const { deps } = setup([say('Done.')]);
    const result = await runAgent([], 'Hello', deps);
    expect(result.outcome).toBe('done');
    expect(result.messages).toHaveLength(2);
  });

  it('runs tools and sends their results back', async () => {
    const run = vi.fn(async () => 'cut');
    const { deps, sent } = setup([call('split', { id: 'clip-1' }), say('Split it.')], {
      tools: [tool('split', run)],
    });
    const result = await runAgent([], 'Split', deps);
    expect(run).toHaveBeenCalledWith(deps.context, { id: 'clip-1' });
    expect(result.outcome).toBe('done');
    expect(results(sent[1])).toEqual([
      {
        type: 'toolResult',
        id: 'call-split',
        name: 'split',
        content: 'cut',
        images: [],
        isError: false,
      },
    ]);
  });

  it('reports errors, unknown tools, missing fields and invalid JSON to the model', async () => {
    const failing = tool(
      'fail',
      vi.fn(async () => Promise.reject(Error('Track is locked.'))),
    );
    const invalid: Reply = {
      message: {
        role: 'assistant',
        parts: [{ type: 'toolCall', id: 'bad', name: 'fail', input: null, invalid: 'EOF' }],
      },
      stop: 'tools',
      usage,
    };
    const { deps } = setup(
      [call('fail', { id: 'a' }), call('nope', {}), call('fail', {}), invalid, say('Sorry.')],
      { tools: [failing] },
    );
    const result = await runAgent([], 'Go', deps);
    const errors = results(result.messages).map((p) => p.type === 'toolResult' && p.content);
    expect(errors[0]).toBe('Track is locked.');
    expect(errors[1]).toMatch(/no tool named nope/);
    expect(errors[2]).toMatch(/Missing required fields: id/);
    expect(errors[3]).toMatch(/not valid JSON/);
  });

  it('asks before risky steps and does not run declined ones', async () => {
    const run = vi.fn(async () => 'saved');
    const { deps } = setup([call('save', { id: 'p' }), say('Not saved.')], {
      tools: [tool('save', run, 'confirm')],
      confirm: vi.fn(async () => false),
    });
    const result = await runAgent([], 'Save', deps);
    expect(deps.confirm).toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(results(result.messages)[0]).toMatchObject({ isError: true });
  });

  it('skips approval when the user turned it off', async () => {
    const run = vi.fn(async () => 'saved');
    const { deps } = setup([call('save', { id: 'p' }), say('Saved.')], {
      tools: [tool('save', run, 'confirm')],
      confirmRisky: false,
    });
    await runAgent([], 'Save', deps);
    expect(deps.confirm).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalled();
  });

  it('stops at the step limit', async () => {
    const replies = Array.from({ length: 5 }, (_, i) => call('split', { id: 'c' }, `c${i}`));
    const { deps } = setup(replies, { tools: [tool('split')], maxSteps: 3 });
    const result = await runAgent([], 'Loop', deps);
    expect(result.outcome).toBe('limit');
    expect(deps.send).toHaveBeenCalledTimes(3);
  });

  it('answers every tool call when stopped part way', async () => {
    let deps!: LoopDeps;
    let controller!: AbortController;
    const first = tool(
      'first',
      vi.fn(async () => (controller.abort(), 'done')),
    );
    const twoCalls: Reply = {
      message: {
        role: 'assistant',
        parts: [
          { type: 'toolCall', id: 'a', name: 'first', input: { id: '1' } },
          { type: 'toolCall', id: 'b', name: 'first', input: { id: '2' } },
        ],
      },
      stop: 'tools',
      usage,
    };
    ({ deps, controller } = setup([twoCalls, say('never')], { tools: [first] }));
    const result = await runAgent([], 'Go', deps);
    expect(result.outcome).toBe('stopped');
    const answered = results(result.messages);
    expect(answered).toHaveLength(2);
    expect(answered[1]).toMatchObject({ id: 'b', isError: true });
    expect(first.run).toHaveBeenCalledTimes(1);
  });

  it('never runs a tool call cut off by the length limit', async () => {
    const run = vi.fn(async () => 'ran');
    const cut: Reply = { ...call('split', { id: 'clip-1' }), stop: 'length' };
    const { deps } = setup([cut, say('Retried.')], { tools: [tool('split', run)] });
    const result = await runAgent([], 'Split', deps);
    expect(run).not.toHaveBeenCalled();
    expect(results(result.messages)[0]).toMatchObject({ id: 'call-split', isError: true });
    expect(result.outcome).toBe('done');
  });

  it('reports a failed request', async () => {
    const { deps } = setup([Error('Network down')]);
    const result = await runAgent([], 'Go', deps);
    expect(result).toMatchObject({ outcome: 'failed', error: 'Network down' });
  });

  it('keeps refusals and their explanation', async () => {
    const notices: string[] = [];
    const refusal: Reply = { ...say(''), stop: 'refusal', notice: 'Not allowed.' };
    const { deps } = setup([refusal], {
      onEvent: (event) => event.kind === 'notice' && notices.push(event.text),
    });
    expect((await runAgent([], 'Go', deps)).outcome).toBe('refused');
    expect(notices).toEqual(['Not allowed.']);
  });

  it('joins a new message to a trailing user turn', () => {
    const history: Message[] = [
      { role: 'user', parts: [{ type: 'text', text: 'a' }] },
      { role: 'assistant', parts: [{ type: 'toolCall', id: 'x', name: 't', input: {} }] },
      {
        role: 'user',
        parts: [
          { type: 'toolResult', id: 'x', name: 't', content: '', images: [], isError: false },
        ],
      },
    ];
    const next = withUserText(history, 'b');
    expect(next).toHaveLength(3);
    expect(next[2].parts.at(-1)).toEqual({ type: 'text', text: 'b' });
  });
});
