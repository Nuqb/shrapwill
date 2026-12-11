import type { Title } from '../../../types';
import { paintBackground, type Paint } from '../../colorPicker/paint';
import type { CSSProperties } from 'react';
export function titlePaint(title: Title): Paint {
  return { color: title.color, opacity: title.format?.fillOpacity ?? 1, fill: title.format?.fill };
}
export function titleInkStyle(title: Title): CSSProperties {
  const paint = titlePaint(title);
  return paint.fill?.kind === 'gradient' || paint.fill?.kind === 'texture'
    ? {
        background: paintBackground(paint),
        backgroundClip: 'text',
        color: 'transparent',
        opacity: paint.opacity,
      }
    : { color: paint.color, opacity: paint.opacity };
}
export function withTitlePaint(title: Title, paint: Paint): Title {
  return {
    ...title,
    color: paint.color,
    format: {
      ...title.format,
      fill: paint.fill,
      fillOpacity: paint.opacity === 1 ? undefined : paint.opacity,
    },
  };
}
