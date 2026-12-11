import { describe, expect, it } from 'vitest';
import { loadedFrame, textureFrame } from './features/preview/ported/TextureTiming';
import { validateExpression } from './features/preview/ported/FrameExpression';
import {
  installPackPrograms,
  knownProgramKind,
  runnableRequirements,
  unsupportedPackKind,
} from './features/preview/ported/registry';

type Fixtures = {
  expressions: unknown[];
  clocks: { progress: number; duration: number; fps: number; width: number; height: number }[];
  referenceFrame: (expression: unknown, count: number, clock: Fixtures['clocks'][number]) => number;
};
// The translator's own evaluation; the native helper is checked against the same cases.
const fixtures = new URL('../scripts/source-script/timing-fixtures.mjs', import.meta.url).href;

const clock = (progress: number, duration = 2, fps = 30) => ({
  progress,
  duration,
  fps,
  resolution: [1920, 1080] as const,
});

describe('recipe texture timing', () => {
  it('evaluates frame expressions exactly like the translator', async () => {
    const { expressions, clocks, referenceFrame } = (await import(
      /* @vite-ignore */ fixtures
    )) as Fixtures;
    for (const expression of expressions)
      for (const sample of clocks)
        expect(
          textureFrame({ timing: 'expression', expression }, 20, {
            ...sample,
            resolution: [sample.width, sample.height],
          }),
        ).toBe(referenceFrame(expression, 20, sample));
  });
  it('plays sequences at their own rate, looping or holding the last frame', () => {
    expect(textureFrame({ timing: 'fps', fps: 10, loop: true }, 4, clock(0.5))).toBe(2);
    expect(textureFrame({ timing: 'fps', fps: 10, loop: false }, 4, clock(0.5))).toBe(3);
    expect(textureFrame({ timing: 'progress', span: 3 }, 8, clock(0.99))).toBe(2);
    expect(textureFrame({ frame: 5 }, 3, clock(0.2))).toBe(2);
    expect(textureFrame({}, 4, clock(0.5))).toBe(2);
    // Video playback frames evenly subsample the original frames.
    expect(loadedFrame(59, 60, 30)).toBe(29);
    expect(loadedFrame(57, 125, 62)).toBe(28);
    // Decoders may yield one playback frame fewer than the probed count.
    expect(loadedFrame(10, 25, 24)).toBe(10);
    expect(loadedFrame(24, 25, 24)).toBe(23);
  });
  it('rejects expression trees outside the accepted node kinds', () => {
    const time = { op: 'uniform', type: 'float', name: 'u_global_time' };
    expect(() => validateExpression(time)).not.toThrow();
    for (const invalid of [
      { ...time, name: 'window' },
      { op: 'call', type: 'float', fn: 'constructor', args: [time] },
      { op: 'eval', type: 'float' },
      { op: 'const', type: 'float', value: 'x' },
      { op: 'bin', type: 'float', o: '**', a: time, b: time },
    ])
      expect(() => validateExpression(invalid)).toThrow();
    let deep: object = time;
    for (let i = 0; i < 500; i++) deep = { op: 'un', type: 'float', o: '-', a: deep };
    expect(() => validateExpression(deep)).toThrow();
  });
  it('offers pack recipes only when both renderers implement their requirements', () => {
    const recipe = (kind: string, requires?: string[]) => ({
      kind,
      status: 'shader',
      body: 'vec4 FUNCNAME(vec2 tc){return INPUT1(tc);}',
      requires,
    });
    expect(runnableRequirements(['texture-timing:fps', 'analysis:source-person'])).toBe(true);
    expect(runnableRequirements(['texture-timing:unknown-feature'])).toBe(false);
    installPackPrograms([
      recipe('pack_timed', ['texture-timing:expression', 'analysis:outgoing-person']),
      recipe('pack_future', ['texture-timing:unknown-feature']),
    ]);
    expect(knownProgramKind('pack_timed')).toBe(true);
    expect(knownProgramKind('pack_future')).toBe(false);
    expect(unsupportedPackKind('pack_future')).toBe(true);
    installPackPrograms([]);
  });
});
