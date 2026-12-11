import type { PinKey, PuppetPin, PuppetRig } from './rig';

export const maxPinKeys = 256;
const rest = { time: 0, dx: 0, dy: 0 };

export function offsetAt(pin: PuppetPin, time: number, rig: PuppetRig, aspect: number) {
  if (pin.cycle === 'nod' && pin.cutout) {
    const [x, y] = pin.cutout.pivot;
    const a =
      (((pin.cutout.angle * Math.PI) / 180) * (1 - Math.cos((2 * Math.PI * time) / rig.period))) /
      2;
    const vx = (pin.x - x) * aspect,
      vy = pin.y - y;
    return {
      dx: ((Math.cos(a) - 1) * vx - Math.sin(a) * vy) / aspect,
      dy: Math.sin(a) * vx + (Math.cos(a) - 1) * vy,
    };
  }
  if (pin.cycle) {
    const d = Math.sin((2 * Math.PI * time) / rig.period) * 0.075 * rig.amount * pin.travel;
    return {
      dx: pin.cycle === 'sway' ? d * Math.min(1, 1 / aspect) : 0,
      dy: pin.cycle === 'bob' ? d * Math.min(1, aspect) : 0,
    };
  }
  let left = rest;
  for (const right of pin.keys ?? []) {
    if (time < right.time) {
      const t = Math.max(0, (time - left.time) / (right.time - left.time));
      const w = t * t * (3 - 2 * t);
      return { dx: left.dx + (right.dx - left.dx) * w, dy: left.dy + (right.dy - left.dy) * w };
    }
    left = right;
  }
  return { dx: left.dx, dy: left.dy };
}

export function withKey(pin: PuppetPin, key: PinKey) {
  const keys = (pin.keys ?? []).filter((k) => Math.abs(k.time - key.time) > 1e-6);
  if (keys.length >= maxPinKeys) return pin;
  return {
    ...pin,
    cycle: undefined,
    local: undefined,
    keys: [...keys, key].sort((a, b) => a.time - b.time),
  };
}

// Connect recognized joints through the closest visible joint on their anatomical chain.
export function linkDetected(pins: PuppetPin[]) {
  const chains = [
    ['Hips', 'Chest', 'Head'],
    ...['Left', 'Right'].flatMap((s) => [
      ['Chest', s + ' shoulder', s + ' elbow', s + ' wrist'],
      ['Hips', s + ' hip', s + ' knee', s + ' ankle'],
    ]),
    ...['Thumb', 'Index', 'Middle', 'Ring', 'Little'].map((s) => [
      'Wrist',
      'Palm',
      s + ' base',
      s + ' joint',
      s + ' outer joint',
      s + ' tip',
    ]),
  ];
  const linked = pins.map((p) => ({ ...p }));
  for (const chain of chains) {
    let previous: number | undefined;
    for (const name of chain) {
      const i = pins.findIndex((p) => (p.joint ?? p.label) === name);
      if (i < 0) continue;
      if (previous !== undefined) linked[i].parent = previous;
      previous = i;
    }
  }
  linked.forEach((pin, i) => {
    if (
      i === 0 ||
      pin.parent !== undefined ||
      chains.some((chain) => chain.includes(pin.joint ?? pin.label))
    )
      return;
    const distance = (p: PuppetPin) => Math.hypot(p.x - pin.x, p.y - pin.y);
    let nearest = 0;
    for (let j = 1; j < i; j++) if (distance(linked[j]) < distance(linked[nearest])) nearest = j;
    pin.parent = nearest;
  });
  return linked;
}

export function removePin(pins: PuppetPin[], removed: number) {
  return pins
    .filter((_, i) => i !== removed)
    .map((p) => {
      const parent = p.parent === removed ? pins[removed].parent : p.parent;
      return { ...p, parent: parent === undefined ? undefined : parent - Number(parent > removed) };
    });
}
