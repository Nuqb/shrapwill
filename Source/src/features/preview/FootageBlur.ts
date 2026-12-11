import type { RenderClip } from '../../types';
import { assetUrl } from '../../services/desktop/client';
import { previewFootageBlur } from '../../services/desktop/footageBlur';

type Entry = {
  key: string;
  timer?: ReturnType<typeof setTimeout>;
  video?: HTMLVideoElement;
  error?: string;
};
/** Prepared clip-local footage, with the normal player retaining ownership of sound. */
export class FootageBlur {
  private entries = new Map<string, Entry>();
  private queue = Promise.resolve();
  constructor(private changed: () => void) {}
  frame(rc: RenderClip, time: number, playing: boolean, rate: number, fps: number) {
    const v = rc.clip.props.video,
      id = rc.clip.id;
    if (!v?.footageBlurEnabled || v.blurRange === 0 || v.blurIntensity === 0) {
      this.release(id);
      return;
    }
    const key = JSON.stringify([
      rc.source,
      rc.clip.sourceIn,
      rc.clip.duration,
      fps,
      v.blurRange,
      v.blurIntensity,
      v.blurDirection,
    ]);
    let entry = this.entries.get(id);
    if (entry?.key !== key) {
      this.release(id);
      const item: Entry = { key };
      this.entries.set(id, item);
      entry = item;
      item.timer = setTimeout(() => {
        this.queue = this.queue.then(async () => {
          if (this.entries.get(id) !== item) return;
          try {
            const path = await previewFootageBlur(id, v);
            if (this.entries.get(id) !== item) return;
            const video = document.createElement('video');
            item.video = video;
            video.crossOrigin = 'anonymous';
            video.muted = true;
            video.playsInline = true;
            video.onloadeddata = video.onseeked = this.changed;
            video.onerror = () => {
              item.error = 'Motion blur preview could not be decoded.';
              this.changed();
            };
            video.src = assetUrl(path);
          } catch (error) {
            item.error = String(error);
          }
          this.changed();
        });
      }, 220);
    }
    const el = entry.video;
    if (!el || el.readyState < 2) return;
    const target = Math.min(time, Math.max(0, el.duration - 0.001));
    if (!el.seeking && Math.abs(el.currentTime - target) > (playing ? 0.12 : 0.5 / fps))
      el.currentTime = target;
    if (el.playbackRate !== rate) el.playbackRate = rate;
    if (playing && el.paused) void el.play().catch(() => {});
    if (!playing && !el.paused) el.pause();
    return el.seeking ? undefined : el;
  }
  status() {
    for (const e of this.entries.values()) {
      if (e.error) return e.error;
      if (!e.video || e.video.readyState < 2) return 'Preparing motion blur…';
    }
    return '';
  }
  release(id: string) {
    const e = this.entries.get(id);
    if (!e) return;
    clearTimeout(e.timer);
    if (e.video) {
      e.video.onloadeddata = e.video.onseeked = e.video.onerror = null;
      e.video.pause();
      e.video.removeAttribute('src');
      e.video.load();
    }
    this.entries.delete(id);
  }
  retain(ids: Set<string>) {
    for (const id of this.entries.keys()) if (!ids.has(id)) this.release(id);
  }
}
