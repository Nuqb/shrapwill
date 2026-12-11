import type { PuppetPin } from './rig';

const bodyChains = [
  ['Head', 'Chest', 'Hips'],
  ...['Left', 'Right'].flatMap((side) => [
    ['Chest', side + ' shoulder', side + ' elbow', side + ' wrist'],
    ['Hips', side + ' hip', side + ' knee', side + ' ankle'],
  ]),
];
const handChains = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].map((finger) => [
  'Palm',
  finger + ' base',
  finger + ' joint',
  finger + ' outer joint',
  finger + ' tip',
]);

export function PinGuides({
  pins,
  selected,
  connected,
}: {
  pins: PuppetPin[];
  selected: number;
  connected: boolean;
}) {
  if (connected)
    return (
      <svg aria-hidden="true" className="puppet-pin-guides">
        {pins.map((p, i) => {
          const parent = p.parent === undefined ? undefined : pins[p.parent];
          return (
            parent && (
              <line
                key={i}
                x1={parent.x * 100 + '%'}
                y1={parent.y * 100 + '%'}
                x2={p.x * 100 + '%'}
                y2={p.y * 100 + '%'}
                className={i === selected || p.parent === selected ? 'highlight' : ''}
              />
            )
          );
        })}
      </svg>
    );
  const named = new Map(pins.map((pin, i) => [pin.joint ?? pin.label, i]));
  const edges = [];
  for (const chain of [...bodyChains, ['Wrist', 'Palm'], ...handChains]) {
    for (let i = 1; i < chain.length; i++) {
      const a = named.get(chain[i - 1]),
        b = named.get(chain[i]);
      if (a === undefined || b === undefined) continue;
      edges.push(
        <line
          key={chain[i - 1] + chain[i]}
          x1={100 * pins[a].x + '%'}
          y1={100 * pins[a].y + '%'}
          x2={100 * pins[b].x + '%'}
          y2={100 * pins[b].y + '%'}
          className={a === selected || b === selected ? 'highlight' : ''}
        />,
      );
    }
  }
  return (
    <svg aria-hidden="true" className="puppet-pin-guides">
      {edges}
    </svg>
  );
}
