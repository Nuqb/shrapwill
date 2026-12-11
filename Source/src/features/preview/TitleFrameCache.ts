import { contentLibrary } from '../../services/desktop/contentLibrary';
import { assetUrl } from '../../bridge';
import { titleFrame } from '../../services/desktop/titleFrames';
import type { RenderClip, Title } from '../../types';
import { previewImage } from './previewImage';

type Load = (clipId: string, frame: number, draft?: Title) => Promise<HTMLImageElement>;
type Wanted = { key: string; clipId: string; frame: number; draft?: Title };

/** Decoded animated-title frames kept for redraws and short scrubs. */
const capacity = 24;

/** Renders (or reads from the native frame cache) and decodes one title frame. */
async function loadFrame(clipId: string, frame: number, draft?: Title) {
  const image = previewImage(assetUrl(await titleFrame(clipId, frame, draft)));
  await image.decode();
  return image;
}

/**
 * Animated frames of layered titles for the preview. One frame is requested at a time;
 * while it renders, the newest wanted frame replaces older wishes, and the caller draws the
 * still poster until the frame is ready. A finished frame calls `changed` so paused previews
 * redraw. Keys include the poster path, which changes with the template and with what the
 * content pack provides, so installing the pack refreshes frames.
 */
export class TitleFrameCache {
  private frames = new Map<string, HTMLImageElement>();
  private failed = new Set<string>();
  private wanted = new Map<string, Wanted>();
  private inFlight?: string;
  private disposed = false;
  constructor(
    private changed: () => void,
    private load: Load = loadFrame,
  ) {}

  static animated(rc: RenderClip) {
    if (!rc.clip.title) return false;
    if (rc.clip.title.template) return true;
    const a = rc.clip.props.animation;
    return (
      !!a &&
      contentLibrary().motions.some(
        (m) => m.animator && (m.id === a.inPreset || m.id === a.outPreset),
      )
    );
  }

  /** The decoded frame at timeline `frame`, or undefined while it is not ready. */
  image(rc: RenderClip, frame: number, playing = false) {
    const draft = rc.draftTitle;
    const local =
      draft && !TitleFrameCache.animated(rc)
        ? 0
        : Math.max(0, Math.min(rc.clip.duration - 1, frame - rc.clip.start));
    const prefix = `${rc.source}|${rc.clip.id}|${rc.clip.duration}|${JSON.stringify(rc.clip.props?.animation)}|`;
    const draftPrefix = prefix + 'draft|';
    const key = draft ? draftPrefix + local + '|' + JSON.stringify(draft) : prefix + local;
    const image = this.frames.get(key);
    if (image) {
      this.frames.delete(key);
      this.frames.set(key, image);
      return image;
    }
    if (!this.failed.has(key)) {
      this.wanted.set(rc.clip.id, { key, clipId: rc.clip.id, frame: local, draft });
      this.next();
    }
    if (draft || playing) {
      for (const [candidate, loaded] of [...this.frames].reverse()) {
        if (draft && candidate.startsWith(draftPrefix + local + '|')) return loaded;
        if (!candidate.startsWith(prefix)) continue;
        const age = local - Number(candidate.slice(prefix.length));
        if (age >= 0 && age < 24) return loaded;
      }
    }
    return undefined;
  }

  private next() {
    if (this.inFlight || this.disposed) return;
    const wish = [...this.wanted.values()].find(
      (item) => !this.frames.has(item.key) && !this.failed.has(item.key),
    );
    if (!wish) return;
    this.wanted.delete(wish.clipId);
    this.inFlight = wish.key;
    void this.load(wish.clipId, wish.frame, wish.draft)
      .then((image) => this.store(wish.key, image))
      .catch(() => this.remember(wish.key))
      .finally(() => {
        this.inFlight = undefined;
        if (this.disposed) return;
        this.changed();
        this.next();
      });
  }

  private store(key: string, image: HTMLImageElement) {
    if (this.disposed) return;
    this.frames.set(key, image);
    while (this.frames.size > capacity) this.frames.delete(this.frames.keys().next().value!);
  }

  private remember(key: string) {
    this.failed.add(key);
    if (this.failed.size > 256) this.failed.delete(this.failed.values().next().value!);
  }

  dispose() {
    this.disposed = true;
    this.frames.clear();
    this.wanted.clear();
  }
}
