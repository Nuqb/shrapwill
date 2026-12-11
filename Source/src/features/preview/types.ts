import type { FrameRate, Project, Properties, RenderPlan, PreviewSource } from '../../types';

export type PreviewInteraction = {
  project: Project;
  playerClipId?: string;
  select: (id?: string) => void;
  draft: (props: Properties | null) => void;
  commit: (id: string, props: Properties) => Promise<unknown>;
};
export type Props = {
  plan: RenderPlan | null;
  selectedClipId?: string;
  interaction?: PreviewInteraction;
  frame: number;
  onFrame: (n: number) => void;
  playing: boolean;
  timelineSeek?: { frame: number };
  onPlaying: (v: boolean) => void;
  fps: FrameRate;
  quality: number;
  onQuality: (n: number) => void;
  source: PreviewSource | null;
  onClearSource: () => void;
  onNeedMedia: (ids: string[], forceProxy?: boolean) => void;
};
