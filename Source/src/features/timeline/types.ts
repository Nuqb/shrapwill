import { type RefObject } from 'react';
import type { Project, Edit, Properties } from '../../types';
import type { KeyframeRow } from './keyframeEdits';
export type TimelineTool = 'select' | 'razor' | 'forward' | 'backward' | 'zoom';
export interface TimelineControls {
  revealFrame: (frame: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  trackMenu: () => void;
}
export interface Props {
  onExportRange?: (start: number, end: number) => void;
  selectedTracks: string[];
  onSelectedTracks: (ids: string[]) => void;
  onMagneticChange: () => void;
  tool: TimelineTool;
  onToolChange: (tool: TimelineTool) => void;
  snap: boolean;
  onSnapChange: (value: boolean) => void;
  controls: RefObject<TimelineControls | null>;
  project: Project;
  frame: number;
  onFrame: (n: number) => void;
  selected: string[];
  onSelected: (ids: string[]) => void;
  edit: (op: Edit) => Promise<unknown>;
  addMedia: (id: string, track: string, start: number) => void;
  addTitle: (style: string, start: number, track?: string) => void;
  /** Opens the Auto Captions panel in the Titles library. */
  onAutoCaptions?: () => void;
  split: () => void;
  remove: (ripple: boolean) => void;
  detach: () => void;
  /** Swaps one media clip's media for a chosen file. */
  replaceMedia?: (clipId: string) => void;
  /** Live preview of the selected clip while a keyframe row is dragged. */
  onDraft?: (props: Properties | null) => void;
}
export type ContextMenu = { x: number; y: number } & (
  | { kind: 'tracks'; ids: string[]; trackId: string }
  | { kind: 'clips'; ids: string[] }
  | { kind: 'ruler'; frame: number }
  | { kind: 'keyframe'; clipId: string; frame: number; row: KeyframeRow }
);
