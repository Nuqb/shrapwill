export interface PuppetPin {
  label: string;
  joint?: string;
  x: number;
  y: number;
  radius: number;
  travel: number;
  local?: LocalMotion;
  parent?: number;
  keys?: PinKey[];
  cycle?: 'sway' | 'bob' | 'hold' | 'nod';
  cutout?: PinCutout;
}
export interface PinCutout {
  points: [number, number][];
  pivot: [number, number];
  angle: number;
}
export interface PinKey {
  time: number;
  dx: number;
  dy: number;
}
export interface LocalMotion {
  radius: [number, number];
  offset: [number, number];
  nod: boolean;
  rotation?: number;
}
export const nodDegrees = (local: LocalMotion) => (local.nod ? (local.rotation ?? -22) : 0);
export function neckPivot(local: LocalMotion): [number, number] {
  return [-Math.sign(nodDegrees(local)) * local.radius[0] * 0.3, local.radius[1] * 0.68];
}
export interface PuppetRig {
  preset: 'sway' | 'bob' | 'local' | 'pose';
  amount: number;
  period: number;
  pins: PuppetPin[];
}
export const maxPins = 32;
export const emptyRig: PuppetRig = { preset: 'pose', amount: 0.45, period: 3, pins: [] };
export const activeRig = (rig?: PuppetRig) =>
  rig?.preset === 'pose'
    ? rig.pins.some((p) => p.cycle !== 'hold' && (p.keys?.length || p.cycle || p.local))
    : !!rig?.amount &&
      rig.pins.some(
        (p) =>
          p.travel !== 0 &&
          (rig.preset !== 'local' ||
            (p.local && (nodDegrees(p.local) !== 0 || p.local.offset.some((n) => n !== 0)))),
      );
