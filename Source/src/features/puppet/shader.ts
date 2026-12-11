import body from './warp.frag?raw';
import { nodDegrees, type PuppetRig } from './rig';
import { offsetAt } from './pose';

export const puppetProgram = {
  kind: 'internal/puppet',
  name: 'Puppet',
  status: 'shader',
  body,
  preamble: '',
  sceneInputs: 1,
};

export function bindPuppet(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  rig: PuppetRig,
  clock: { time: number; aspect: number },
) {
  gl.uniform1i(gl.getUniformLocation(program, 'puppetPose'), Number(rig.preset === 'pose'));
  const cutPin = rig.preset === 'pose' ? rig.pins.findIndex((p) => p.cutout) : -1;
  gl.uniform1i(gl.getUniformLocation(program, 'cutPin'), cutPin);
  const cutout = rig.pins[cutPin]?.cutout;
  if (cutout) {
    const xs = cutout.points.map((p) => p[0]),
      ys = cutout.points.map((p) => p[1]);
    gl.uniform4f(
      gl.getUniformLocation(program, 'cutBounds'),
      Math.min(...xs),
      Math.min(...ys),
      Math.max(...xs),
      Math.max(...ys),
    );
    gl.uniform1i(gl.getUniformLocation(program, 'cutCount'), cutout.points.length);
    gl.uniform2fv(gl.getUniformLocation(program, 'cutPivot'), cutout.pivot);
    gl.uniform2fv(gl.getUniformLocation(program, 'cutOutline[0]'), cutout.points.flat());
  }
  if (rig.preset === 'pose') {
    gl.uniform1iv(
      gl.getUniformLocation(program, 'puppetLink[0]'),
      rig.pins.map((p, i) => p.parent ?? rig.pins.findIndex((child) => child.parent === i)),
    );
    gl.uniform2fv(
      gl.getUniformLocation(program, 'puppetOffsets[0]'),
      rig.pins.flatMap((p) => {
        const { dx, dy } = offsetAt(p, clock.time, rig, clock.aspect);
        return [dx, dy];
      }),
    );
  }
  gl.uniform1i(gl.getUniformLocation(program, 'puppetCount'), rig.pins.length);
  gl.uniform1fv(
    gl.getUniformLocation(program, 'puppetDegrees[0]'),
    rig.pins.map((p) => (p.local ? nodDegrees(p.local) : 0)),
  );
  gl.uniform1f(
    gl.getUniformLocation(program, 'puppetLocalAmount'),
    rig.preset === 'local' || (rig.preset === 'pose' && rig.pins.some((p) => p.local))
      ? rig.amount
      : 0,
  );
  gl.uniform4fv(
    gl.getUniformLocation(program, 'puppetLocal[0]'),
    rig.pins.flatMap(({ local }) =>
      local
        ? [local.radius[0] * (local.nod ? -1 : 1), local.radius[1], ...local.offset]
        : [0, 0, 0, 0],
    ),
  );
  gl.uniform4fv(
    gl.getUniformLocation(program, 'puppetPins[0]'),
    rig.pins.flatMap((p) => [p.x, p.y, p.radius, p.travel]),
  );
  gl.uniform3f(
    gl.getUniformLocation(program, 'puppetMotion'),
    rig.preset === 'sway' ? rig.amount : 0,
    rig.preset === 'bob' ? rig.amount : 0,
    rig.period,
  );
}
