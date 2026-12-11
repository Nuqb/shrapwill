import type { Title, TitleFill } from '../../../types';

/** The parts of a title a style preset replaces. */
export type TitleLook = Pick<Title, 'style' | 'color'> & {
  fill?: TitleFill | null;
  fillOpacity?: number | null;
};
/** The plain look: no lettering effect, white text. */
export const plainLook: TitleLook = { style: 'plain', color: '#ffffff' };

/** Each title's look from before any preset was picked this session, by clip id. */
const earlierLooks = new Map<string, TitleLook>();

/** Remembers a title's look the first time its presets are shown; later calls keep the first. */
export function rememberLook(
  clipId: string,
  title: Pick<Title, 'style' | 'color' | 'format'>,
): TitleLook {
  let look = earlierLooks.get(clipId);
  if (!look) {
    look = {
      style: title.style,
      color: title.color,
      fill: title.format?.fill,
      fillOpacity: title.format?.fillOpacity,
    };
    earlierLooks.set(clipId, look);
  }
  return look;
}

/**
 * What None restores: the title's earlier look, unless that was itself one of
 * the lettering presets, in which case the plain look.
 */
export function noneLook(earlier: TitleLook, presetStyles: ReadonlySet<string>): TitleLook {
  return presetStyles.has(earlier.style) ? plainLook : earlier;
}

/**
 * `title` with the whole look of `source`: style, colour, size and formatting.
 * The text, caption speaker and design stay; this matches what Apply to all copies.
 */
export function copyTitleLook(title: Title, source: Title): Title {
  return {
    ...title,
    style: source.style,
    color: source.color,
    fontSize: source.fontSize,
    format: source.format,
    imagePath: null,
  };
}
