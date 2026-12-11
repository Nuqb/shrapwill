import { Archive, Plus } from 'lucide-react';
import { useState } from 'react';
import {
  readColors,
  rememberColor,
  readGradients,
  rememberGradient,
} from '../../services/pickerPalette';
import { gradientCss, type Gradient } from './paint';
const presets = (
  'ffffff 000000 67afe2 0900ff 164581 ff862a dda46a d76ada ff9900 ffee00 ' +
  '30ff00 00ffe2 00cfff 0097ee 6543ff 8000ff ef00bb ff0000 ffd1cb ffe7c2 ffffc5 ' +
  'dcffe1 d0fff8 d0f7fc c7e7ff cfc6ff e1bfff fac9ff d2a1a5 8a6760 7f6d59 807e43 ' +
  '547650 497875 538490 59788c 4b4965 704c7d 804e7a 854c4d 171717 333333 494949'
)
  .split(' ')
  .map((hex) => '#' + hex);
type ShelfProps<T> = { value: T; choose: (v: T) => void };
export function Swatches({ color, choose }: { color: string; choose: (c: string) => void }) {
  return (
    <Shelf
      value={color}
      choose={choose}
      presets={presets}
      read={readColors}
      save={rememberColor}
      name={(c) => c.toUpperCase()}
      background={(c) => c}
      kind="color"
    />
  );
}
const gradients = [
  ['#ffffff', '#000000'],
  ['#00edda', '#2259ff'],
  ['#ffce59', '#fb4d82'],
  ['#ea66ff', '#4764ef'],
  ['#fff2cf', '#b68644'],
].map(
  ([start, end]): Gradient => ({
    kind: 'gradient',
    angle: 0,
    stops: [
      { position: 0, color: start },
      { position: 1, color: end },
    ],
  }),
);
export function GradientSwatches(props: ShelfProps<Gradient>) {
  return (
    <Shelf
      {...props}
      presets={gradients}
      read={readGradients}
      save={rememberGradient}
      name={(g) => g.stops.map((s) => s.color).join(' → ') + ' at ' + g.angle + '°'}
      background={(g) => gradientCss(g)}
      kind="gradient"
    />
  );
}
function Shelf<T>({
  value,
  choose,
  presets,
  read,
  save,
  name,
  background,
  kind,
}: ShelfProps<T> & {
  presets: T[];
  read: (s: 'recent' | 'presets') => T[];
  save: (s: 'presets', v: T) => T[];
  name: (v: T) => string;
  background: (v: T) => string;
  kind: string;
}) {
  const [shelf, setShelf] = useState<'recent' | 'presets'>('recent'),
    [custom, setCustom] = useState(() => read('presets'));
  const entries = shelf === 'recent' ? read('recent') : [...custom, ...presets];
  const colors = [...new Map(entries.map((v) => [JSON.stringify(v), v])).values()];
  return (
    <section className="cp-shelf">
      <div className="cp-tabs cp-shelf-tabs">
        {(['recent', 'presets'] as const).map((k) => (
          <button type="button" key={k} aria-pressed={k === shelf} onClick={() => setShelf(k)}>
            {k === 'recent' ? 'Recent' : 'Presets'}
          </button>
        ))}
      </div>
      <div className="cp-swatches">
        {shelf === 'presets' && (
          <button
            type="button"
            aria-label={'Save current ' + kind}
            title={'Save current ' + kind}
            onClick={() => setCustom(save('presets', value))}
          >
            <Plus size={13} />
          </button>
        )}
        {colors.map((c) => (
          <button
            type="button"
            key={JSON.stringify(c)}
            style={{ background: background(c) }}
            title={name(c)}
            aria-label={'Use ' + name(c)}
            onClick={() => choose(c)}
          />
        ))}
      </div>
      {!colors.length && (
        <div className="cp-empty">
          <Archive size={30} />
          <span>Recently used {kind}s appear here.</span>
        </div>
      )}
    </section>
  );
}
