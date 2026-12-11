import type { Title, TitleAlign, TitleFormat, TitleTextCase } from '../../../types';

/** Mirrors the core defaults: every value follows the title's style until changed. */
export const titleFormatDefaults: TitleFormat = {
  fontFamily: '',
  bold: null,
  italic: false,
  underline: false,
  letterSpacing: null,
  lineSpacing: null,
  textCase: '',
  align: '',
  vertical: null,
  verticalAnchor: 'style',
  background: { enabled: false, color: '#000000', opacity: 0.6, radius: 8, spread: 0 },
  outline: { enabled: false, color: '#000000', width: 4, opacity: 1, blur: 0 },
  shadow: { enabled: false, color: '#000000', opacity: 0.6, blur: 6, distance: 6, angle: 45 },
  glow: { enabled: false, color: '#ffffff', intensity: 0.5, range: 25 },
  path: { kind: 'straight', strength: 50, offset: 50 },
  perspective: { enabled: false, x: 0, y: 0, z: 0, strength: 0, blur: 0 },
};

/** Fonts bundled with Windows; titles fall back to a system font when one is missing. */
export const titleFonts = [
  'Arial',
  'Arial Black',
  'Bahnschrift',
  'Calibri',
  'Cambria',
  'Candara',
  'Comic Sans MS',
  'Consolas',
  'Constantia',
  'Corbel',
  'Courier New',
  'Franklin Gothic Medium',
  'Gabriola',
  'Georgia',
  'Impact',
  'Ink Free',
  'Lucida Console',
  'Palatino Linotype',
  'Segoe Print',
  'Segoe Script',
  'Segoe UI',
  'Sitka Text',
  'Tahoma',
  'Times New Roman',
  'Trebuchet MS',
  'Verdana',
];

export const textCases: { value: TitleTextCase; label: string }[] = [
  { value: '', label: 'As typed' },
  { value: 'upper', label: 'UPPERCASE' },
  { value: 'lower', label: 'lowercase' },
  { value: 'title', label: 'Title Case' },
];

export const alignments: { value: Exclude<TitleAlign, ''>; label: string }[] = [
  { value: 'left', label: 'Align left' },
  { value: 'center', label: 'Align center' },
  { value: 'right', label: 'Align right' },
];

export const TITLE_TEXT_LIMIT = 2000;

/** The title's complete formatting, with defaults for anything not set. */
export function formatOf(title: Title): TitleFormat {
  const format = title.format ?? {};
  return {
    ...titleFormatDefaults,
    ...format,
    background: { ...titleFormatDefaults.background, ...format.background },
    outline: { ...titleFormatDefaults.outline, ...format.outline },
    shadow: { ...titleFormatDefaults.shadow, ...format.shadow },
    glow: { ...titleFormatDefaults.glow, ...format.glow },
    path: { ...titleFormatDefaults.path, ...format.path },
    perspective: { ...titleFormatDefaults.perspective, ...format.perspective },
  };
}

type FormatPatch = Partial<{
  [Key in keyof TitleFormat]: TitleFormat[Key] extends object
    ? Partial<TitleFormat[Key]>
    : TitleFormat[Key];
}>;

/** A copy of the title with part of its formatting changed. */
export function withFormat(title: Title, patch: FormatPatch): Title {
  const current = formatOf(title);
  return {
    ...title,
    format: {
      ...current,
      ...patch,
      background: { ...current.background, ...patch.background },
      outline: { ...current.outline, ...patch.outline },
      shadow: { ...current.shadow, ...patch.shadow },
      glow: { ...current.glow, ...patch.glow },
      path: { ...current.path, ...patch.path },
      perspective: { ...current.perspective, ...patch.perspective },
    },
  };
}
