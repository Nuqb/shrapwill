import type { ContentLibraryEntry } from '../../services/desktop/contentLibrary';
import type { VideoEffectPreset } from '../library/videoEffects';

export interface LibraryItem {
  type: 'media' | 'title' | 'content' | 'sticker' | 'template' | 'effect';
  id: string;
  name: string;
  kind: 'video' | 'audio';
  duration: number;
  hasAudio?: boolean;
  /** Present for content-library items, which become project media on drop. */
  content?: ContentLibraryEntry;
  effect?: VideoEffectPreset;
}
export interface DropTarget {
  trackId: string;
  frame: number;
  ppf: number;
  clipId?: string;
  /** The drop adds new tracks above the others instead of using `trackId`. */
  newTrack?: boolean;
}
export interface LibraryDrag {
  item: LibraryItem;
  x: number;
  y: number;
  target: DropTarget | null;
}
