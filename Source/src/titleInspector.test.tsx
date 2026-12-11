import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { inspectorTabs } from './features/inspector/clipInspectorTabs';
import { formatOf, titleFormatDefaults, withFormat } from './features/inspector/title/titleFormat';
import { TitlesTab, TitleVideoTab } from './features/inspector/title/TitleInspector';
import { defaults, type Title } from './types';

vi.mock('./services/desktop/client', () => ({ call: vi.fn(), desktop: false }));

const title: Title = {
  text: 'Gelato Night',
  style: 'plain',
  fontSize: 48,
  color: '#ffffff',
  imagePath: null,
};
const picture = { value: defaults, disabled: false, onChange: vi.fn(), onCommit: vi.fn() };
const form = { title, disabled: false, onChange: vi.fn(), onCommit: vi.fn() };

describe('inspector tabs', () => {
  it('gives titles text panels and keeps media tabs for other clips', () => {
    expect(inspectorTabs('video', true)).toEqual(['Titles', 'Video', 'Animation', 'Keyframes']);
    expect(inspectorTabs('video', false)).toEqual([
      'Video',
      'Audio',
      'Speed',
      'Animation',
      'Color',
      'Keyframes',
    ]);
    expect(inspectorTabs('audio', false)).toEqual(['Audio', 'Speed', 'Keyframes']);
  });
});

describe('title formatting', () => {
  it('fills every unset value from the defaults', () => {
    expect(formatOf(title)).toEqual(titleFormatDefaults);
    expect(formatOf({ ...title, format: { outline: { enabled: true } as never } }).outline).toEqual(
      { ...titleFormatDefaults.outline, enabled: true },
    );
  });

  it('changes one nested value without touching the rest', () => {
    const outlined = withFormat(title, { outline: { enabled: true, width: 9 } });
    const shadowed = withFormat(outlined, { shadow: { enabled: true }, bold: true });
    const format = formatOf(shadowed);
    expect(format.outline).toEqual({ ...titleFormatDefaults.outline, enabled: true, width: 9 });
    expect(format.shadow.enabled).toBe(true);
    expect(format.bold).toBe(true);
    expect(shadowed.text).toBe('Gelato Night');
    expect(title.format).toBeUndefined();
  });
});

describe('title inspector panels', () => {
  it('shows text, typography, presets and styling sections', () => {
    const html = renderToStaticMarkup(
      <TitlesTab clipId="title-clip" form={form} name="Gelato Night" onSlotCommit={vi.fn()} />,
    );
    for (const text of [
      'Gelato Night',
      '12/2000',
      'aria-label="Font"',
      'aria-label="Font size"',
      'aria-label="Color"',
      'aria-label="Bold"',
      'aria-label="Italic"',
      'aria-label="Underline"',
      'aria-label="Text case"',
      'aria-label="Align center"',
      'Letter Spacing',
      'Line Height',
      'aria-label="Alignment"',
      'Frame center',
      'Perspective strength',
      'X rotation',
      'Thickness',
      'Spread',
      'Curve strength',
      'Path offset',
      'aria-label="Title style"',
    ])
      expect(html).toContain(text);
    for (const section of [
      'Perspective',
      'Layout Option',
      'Background',
      'Outline',
      'Shadow',
      'Shape',
      'Glow',
      'Bézier path',
    ])
      expect(html).toContain(`<span>${section}</span>`);
    expect(html).not.toContain('<span>Transform</span>');
    expect(html).not.toContain('<span>Compositing</span>');
  });

  it('shows text slots without clip picture controls for layered titles', () => {
    const layered = {
      ...title,
      template: { slots: [{ id: 's1', label: 'Headline', text: 'Hi' }] },
    } as unknown as Title;
    const html = renderToStaticMarkup(
      <TitlesTab
        clipId="title-clip"
        form={{ ...form, title: layered }}
        name="Hi"
        onSlotCommit={vi.fn()}
      />,
    );
    expect(html).toContain('Headline');
    expect(html).not.toContain('<span>Transform</span>');
    expect(html).not.toContain('<span>Compositing</span>');
    expect(html).not.toContain('<span>Outline</span>');
  });

  it('video tab offers scale, position, rotation, blend mode and opacity', () => {
    const cursor = { at: 0, tolerance: 0.01, seek: vi.fn() };
    const html = renderToStaticMarkup(<TitleVideoTab picture={picture} cursor={cursor} />);
    for (const text of [
      '<span>Transform</span>',
      'aria-label="Add Transform keyframe"',
      'aria-label="Previous Transform keyframe"',
      'aria-label="Next Transform keyframe"',
      '<span>Compositing</span>',
      'Flip horizontal',
      'Width',
      'Height',
      'Link width and height',
      'Position X',
      'Rotation',
      'Blend Mode',
      'Opacity',
    ])
      expect(html).toContain(text);
    expect(html).not.toContain('Crop');
  });
});
