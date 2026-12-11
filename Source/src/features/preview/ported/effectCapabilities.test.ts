import { expect, it } from 'vitest';
import { effectCapabilities, motionVariant } from './effectCapabilities';
import type { OriginalProgram } from './registry';

function recipe(expression: string, setup = ''): OriginalProgram {
  return {
    kind: 'unlisted',
    name: 'Fixture',
    status: 'shader',
    preamble: '',
    sceneInputs: 1,
    body: `vec4 FUNCNAME(vec2 tc){${setup} return ${expression};}`,
  };
}

it('distinguishes a static grade, an animated tint, a looping tint and moving geometry', () => {
  const flags = (e: OriginalProgram) => effectCapabilities(e);
  expect(flags(recipe('INPUT(tc)*0.7'))).toEqual({
    animated: false,
    spatial: false,
    offerLoop: false,
  });
  expect(flags(recipe('INPUT(uv)*u_global_time/u_total_time', 'vec2 uv=tc;'))).toEqual({
    animated: true,
    spatial: false,
    offerLoop: true,
  });
  expect(flags(recipe('INPUT(tc)*sin(u_global_time*2.)'))).toEqual({
    animated: true,
    spatial: false,
    offerLoop: false,
  });
  expect(flags(recipe('INPUT(tc+vec2(u_global_time/u_total_time,0.))'))).toEqual({
    animated: true,
    spatial: true,
    offerLoop: true,
  });
});

it('follows scene inputs through passes while excluding unmoving textures and unused code', () => {
  const base = recipe('INPUT(tc)');
  base.preamble = 'vec4 unused(vec2 p){return INPUT(p+vec2(u_global_time));}';
  base.textures = [{ files: ['a', 'b'], frame: 0 }];
  expect(effectCapabilities(base)).toEqual({ animated: false, spatial: false, offerLoop: false });
  const sequence = { ...base, textures: [{ files: ['a', 'b'], timing: 'fps', loop: true }] };
  expect(effectCapabilities(sequence)).toEqual({
    animated: true,
    spatial: false,
    offerLoop: false,
  });
  const map = recipe('INPUT2(tc+vec2(u_global_time))*INPUT1(tc)');
  const effect = { ...map, passes: [{ inputs: [0, 2], body: map.body }] };
  expect(effectCapabilities(effect).spatial).toBe(false);
  const moved = {
    ...effect,
    passes: [
      ...effect.passes,
      { inputs: [-1], body: recipe('INPUT(tc+vec2(u_global_time))').body },
    ],
  };
  const variant = motionVariant(moved, true);
  expect(effectCapabilities(moved).spatial).toBe(true);
  expect(variant.passes?.[0].body).not.toContain('#undef INPUT2');
  expect(variant.passes?.[1].body).toContain('#undef INPUT1');
  expect(motionVariant(moved, false)).toBe(moved);
});
