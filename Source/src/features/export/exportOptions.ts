import { exportDimensions } from '../projects/format';

/** What an export writes: the edited video, its sound alone, or one frame. */
export type ExportKind = 'video' | 'audio' | 'image';
export type ExportQuality = 'draft' | 'balanced' | 'high';
export type VideoCodec = 'h264' | 'hevc' | 'vp9';

/** The choices in the export dialog, remembered between exports. */
export type ExportOptions = {
  kind: ExportKind;
  /** The file format chosen for each kind. */
  formats: Record<ExportKind, string>;
  codec: VideoCodec;
  /** Encode on the graphics card when it supports the codec. */
  gpu: boolean;
  quality: ExportQuality;
  /** Short edge in pixels; 0 keeps the project size. */
  resolution: number;
  /** Folder exports are saved in; empty until one is known. */
  folder: string;
};

/** What the desktop renderer needs to write one export. */
export type ExportSettings = {
  width: number;
  height: number;
  quality: ExportQuality;
  /** "software", or a detected hardware encoder for the codec. */
  encoder: string;
  format: string;
  codec: VideoCodec;
};

type Choice<T extends string> = { value: T; label: string };

export const exportKinds: Choice<ExportKind>[] = [
  { value: 'video', label: 'Video' },
  { value: 'audio', label: 'Audio' },
  { value: 'image', label: 'Image' },
];

export const exportFormats: Record<ExportKind, Choice<string>[]> = {
  video: [
    { value: 'mp4', label: 'MP4' },
    { value: 'mov', label: 'MOV' },
    { value: 'mkv', label: 'MKV' },
    { value: 'webm', label: 'WebM' },
  ],
  audio: [
    { value: 'mp3', label: 'MP3' },
    { value: 'm4a', label: 'M4A' },
    { value: 'wav', label: 'WAV' },
    { value: 'flac', label: 'FLAC' },
  ],
  image: [
    { value: 'png', label: 'PNG' },
    { value: 'jpg', label: 'JPG' },
  ],
};

export const codecLabels: Record<VideoCodec, string> = {
  h264: 'H.264',
  hevc: 'H.265',
  vp9: 'VP9',
};

/** Video codecs each container can hold, most compatible first. */
export function codecsFor(format: string): VideoCodec[] {
  if (format === 'webm') return ['vp9'];
  if (format === 'mkv') return ['h264', 'hevc', 'vp9'];
  return ['h264', 'hevc'];
}

/** The quality steps an audio format offers, as bit rates; lossless formats have none. */
export function audioBitRates(format: string): string[] | null {
  if (format === 'mp3') return ['128 kbps', '192 kbps', '320 kbps'];
  if (format === 'm4a') return ['128 kbps', '192 kbps', '256 kbps'];
  return null;
}

/** The detected hardware encoder for a codec, if the graphics card has one. */
export function hardwareEncoder(codec: VideoCodec, encoders: string[]) {
  return encoders.find((encoder) => encoder.startsWith(`${codec}_`));
}

/** Who made the graphics card behind a hardware encoder. */
export function gpuVendor(encoder: string) {
  if (encoder.endsWith('_nvenc')) return 'NVIDIA';
  if (encoder.endsWith('_qsv')) return 'Intel';
  return 'AMD';
}

export function kindOfFormat(format: string): ExportKind | undefined {
  return (Object.keys(exportFormats) as ExportKind[]).find((kind) =>
    exportFormats[kind].some((choice) => choice.value === format),
  );
}

/** Chooses a format and keeps the codec one that format can hold. */
export function withFormat(options: ExportOptions, format: string): ExportOptions {
  const kind = kindOfFormat(format) ?? options.kind;
  const codecs = codecsFor(format);
  return {
    ...options,
    formats: { ...options.formats, [kind]: format },
    codec: kind === 'video' && !codecs.includes(options.codec) ? codecs[0] : options.codec,
  };
}

export function currentFormat(options: ExportOptions) {
  return options.formats[options.kind];
}

export function exportSettings(
  options: ExportOptions,
  project: { width: number; height: number },
  encoders: string[],
): ExportSettings {
  const format = currentFormat(options);
  const hardware = options.gpu ? hardwareEncoder(options.codec, encoders) : undefined;
  return {
    ...exportDimensions(project.width, project.height, options.resolution),
    quality: options.quality,
    encoder: options.kind === 'video' && hardware ? hardware : 'software',
    format,
    codec: options.codec,
  };
}

/** A file name Windows accepts, built from what the user typed. */
export function exportFileName(title: string, format: string) {
  const name = title
    .replace(/[<>:"/\\|?*]/g, '')
    .split('')
    .filter((character) => character.charCodeAt(0) >= 32)
    .join('')
    .trim()
    .replace(/[. ]+$/, '');
  return `${name || 'Export'}.${format}`;
}

export function joinFolder(folder: string, file: string) {
  return /[\\/]$/.test(folder) ? `${folder}${file}` : `${folder}\\${file}`;
}

/** The notice shown when an export to `path` finishes. */
export function exportedMessage(path: string | null | undefined) {
  const format = path?.split('.').pop()?.toLowerCase() ?? '';
  const kind = kindOfFormat(format) ?? 'video';
  return `Your ${kind} has been exported.`;
}

export const defaultExportOptions: ExportOptions = {
  kind: 'video',
  formats: { video: 'mp4', audio: 'mp3', image: 'png' },
  codec: 'h264',
  gpu: false,
  quality: 'balanced',
  resolution: 0,
  folder: '',
};

const storageKey = 'shrapwill-export-options-v1';

/** The remembered choices, with anything unknown replaced by its default. */
export function readExportOptions(): ExportOptions {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Partial<ExportOptions>;
    return validOptions(stored);
  } catch {
    return defaultExportOptions;
  }
}

export function saveExportOptions(options: ExportOptions) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(options));
  } catch {
    // Storage can be unavailable; the choices still apply for this session.
  }
}

function validOptions(stored: Partial<ExportOptions>): ExportOptions {
  const fallback = defaultExportOptions;
  const pick = <T>(value: unknown, allowed: readonly T[], otherwise: T) =>
    allowed.includes(value as T) ? (value as T) : otherwise;
  const formats = { ...fallback.formats };
  for (const kind of Object.keys(formats) as ExportKind[]) {
    const allowed = exportFormats[kind].map((choice) => choice.value);
    formats[kind] = pick(stored.formats?.[kind], allowed, fallback.formats[kind]);
  }
  const options: ExportOptions = {
    kind: pick(stored.kind, ['video', 'audio', 'image'] as const, fallback.kind),
    formats,
    codec: pick(stored.codec, ['h264', 'hevc', 'vp9'] as const, fallback.codec),
    gpu: stored.gpu === true,
    quality: pick(stored.quality, ['draft', 'balanced', 'high'] as const, fallback.quality),
    resolution: pick(stored.resolution, [0, 1080, 720], fallback.resolution),
    folder: typeof stored.folder === 'string' ? stored.folder : '',
  };
  return withFormat(options, formats.video);
}
