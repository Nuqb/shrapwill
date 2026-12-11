import { useEffect, useState } from 'react';
import { useVisibleBlobUrl } from '../library/usePackTitles';
import {
  contentBlobUrl,
  contentManifest,
  type ContentBlob,
} from '../../services/desktop/contentPack';
import { motionStrip } from '../../services/desktop/titleFrames';
import type { ContentMotion } from '../../services/desktop/contentLibrary';
import { TextShaderSample } from './title/TextShaderSample';
import { AnimationArt } from './AnimationArt';
import { isTitleMotion } from '../preview/animation';

/** Display metadata the motions manifest keeps beside each motion. */
type Meta = {
  id: string;
  categories?: string[];
  cover?: ContentBlob;
  preview?: ContentBlob;
};
/** What a tile needs: bundled presets and pack motions both qualify. */
export type MotionPreset = { id: string; name: string } & Partial<
  Pick<ContentMotion, 'shaderKind' | 'animator' | 'unavailable' | 'titles'>
> &
  Partial<Meta>;

/** Adds each motion's cover, preview video and shelves from the content pack manifest. */
export function withMotionMetadata<T extends { id: string }>(motions: readonly T[]) {
  const metadata = new Map(contentManifest<Meta>('motions')?.entries.map((m) => [m.id, m]));
  return motions.map((m): T & Partial<Meta> => ({ ...metadata.get(m.id), ...m }));
}

/**
 * A motion tile picture: the pack's cover, its preview video while active, or a sampled
 * drawing of the motion's curves when the pack has neither.
 */
export function MotionArt({
  preset,
  direction,
  active,
}: {
  preset?: MotionPreset;
  direction: string;
  active: boolean;
}) {
  const cover = useVisibleBlobUrl<HTMLDivElement>(preset?.cover);
  const [strip, setStrip] = useState<string>();
  const [video, setVideo] = useState<string>();
  useEffect(() => {
    let live = true;
    setVideo(undefined);
    setStrip(undefined);
    if (active && !preset?.preview && preset?.animator)
      void motionStrip(preset.animator).then((url) => {
        if (live) setStrip(url);
      });
    if (active && preset?.preview)
      void contentBlobUrl(preset.preview).then((url) => {
        if (live) setVideo(url);
      });
    return () => {
      live = false;
    };
  }, [active, preset?.preview, preset?.animator]);
  return (
    <div className="text-animation-art" ref={cover.ref}>
      {active && preset?.shaderKind && !preset.preview ? (
        <TextShaderSample kind={preset.shaderKind} />
      ) : active && strip ? (
        <div
          className="text-animation-strip"
          style={{
            backgroundImage: 'url(' + JSON.stringify(strip) + ')',
            animationDirection: direction === 'Out' ? 'reverse' : 'normal',
          }}
        />
      ) : active && video ? (
        <video src={video} muted autoPlay loop playsInline />
      ) : cover.url && (!active || preset?.unavailable || preset?.preview) ? (
        <img src={cover.url} alt="" />
      ) : (
        <AnimationArt
          id={preset?.id ?? ''}
          name={preset?.name ?? 'None'}
          area={direction}
          active={active}
          textSample={!!preset && isTitleMotion(preset)}
        />
      )}
    </div>
  );
}
