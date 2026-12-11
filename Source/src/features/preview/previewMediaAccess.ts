import { createContext, type RefObject } from 'react';

export type PreviewMediaAccess = {
  frame: (
    id: string,
    path: string,
    time: number,
  ) => HTMLImageElement | HTMLVideoElement | undefined;
  image: (id: string) => HTMLImageElement | undefined;
};

export const PreviewMediaContext = createContext<RefObject<PreviewMediaAccess | null> | null>(null);
