import { Circle, Heart, RectangleHorizontal, Square, Star, Ban } from 'lucide-react';
import type { MaskShapeName, ShapeMask } from '../../types';
import { InspectorSection, type PropertyForm } from './InspectorFields';
import { InspectorSlider } from './InspectorSlider';
import { Checkbox } from '../fields/Checkbox';

const shapes: { id: MaskShapeName | ''; name: string; icon: typeof Square }[] = [
  { id: '', name: 'None', icon: Ban },
  { id: 'rectangle', name: 'Rectangle', icon: Square },
  { id: 'ellipse', name: 'Ellipse', icon: Circle },
  { id: 'rounded_rectangle', name: 'Rounded Rectangle', icon: RectangleHorizontal },
  { id: 'star', name: 'Star', icon: Star },
  { id: 'heart', name: 'Heart', icon: Heart },
];
export const defaultMask: ShapeMask = {
  shape: 'rectangle',
  x: 0,
  y: 0,
  width: 0.5,
  height: 0.5,
  rotation: 0,
  radius: 0.2,
  invert: false,
};

/** Shape masks for the selected clip's picture. */
export function MaskControls({ form }: { form: PropertyForm }) {
  const mask = form.value.shapeMask;
  const set = (next: Partial<ShapeMask>, commit: boolean) => {
    const value = { ...form.value, shapeMask: { ...defaultMask, ...mask, ...next } };
    (commit ? form.onCommit : form.onChange)(value);
  };
  const slider = (
    label: string,
    key: 'x' | 'y' | 'width' | 'height' | 'rotation' | 'radius',
    [min, max]: [number, number],
    factor = 100,
    unit = ' %',
  ) =>
    mask && (
      <InspectorSlider
        label={label}
        value={mask[key] * factor}
        min={min}
        max={max}
        step={1}
        unit={unit}
        disabled={form.disabled}
        onChange={(n) => set({ [key]: n / factor }, false)}
        onCommit={(n) => set({ [key]: n / factor }, true)}
        onReset={() => set({ [key]: defaultMask[key] }, true)}
      />
    );
  return (
    <InspectorSection title="Mask">
      <div className="mask-shapes" role="radiogroup" aria-label="Mask shape">
        {shapes.map(({ id, name, icon: Icon }) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={(mask?.shape ?? '') === id}
            title={name}
            aria-label={name}
            disabled={form.disabled}
            onClick={() =>
              form.onCommit({
                ...form.value,
                shapeMask: id ? { ...defaultMask, ...mask, shape: id } : undefined,
              })
            }
          >
            <Icon size={16} />
          </button>
        ))}
      </div>
      {mask && (
        <>
          {slider('Position X', 'x', [-100, 100])}
          {slider('Position Y', 'y', [-100, 100])}
          {slider('Width', 'width', [1, 200])}
          {slider('Height', 'height', [1, 200])}
          {slider('Rotation', 'rotation', [-180, 180], 1, '°')}
          {mask.shape === 'rounded_rectangle' && slider('Corner radius', 'radius', [0, 50])}
          <Checkbox
            className="inspector-checkbox"
            checked={mask.invert}
            disabled={form.disabled}
            onChange={(invert) => set({ invert }, true)}
          >
            Invert mask
          </Checkbox>
        </>
      )}
    </InspectorSection>
  );
}
