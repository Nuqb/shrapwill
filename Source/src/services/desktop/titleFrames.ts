import { assetUrl, call } from './client';
import type { Title } from '../../types';

/** Local file path of one rendered frame of an animated title, offset from the clip start. */
export const titleFrame = (clipId: string, frame: number, draft?: Title) =>
  call<string>('preview_title_frame', { request: { clipId, frame, draft } });
const strips = new Map<string, Promise<string | undefined>>();
export function motionStrip(id: string) {
  let strip = strips.get(id);
  if (!strip) {
    strip = call<string>('title_motion_strip', { id })
      .then(assetUrl)
      .catch(() => undefined);
    strips.set(id, strip);
  }
  return strip;
}
