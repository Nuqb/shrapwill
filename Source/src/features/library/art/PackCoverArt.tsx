import { useEffect, useRef, useState, type ReactNode } from 'react';
import { contentCoverUrl } from '../../../services/desktop/contentPack';
import type { PackCover } from '../packPresets';

/** The preset's own cover image from the content pack, or its name while unavailable. */
export function PackCoverArt({
  cover,
  name,
  fallback,
}: {
  cover?: PackCover;
  name: string;
  fallback?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>();
  useEffect(() => {
    let current = true;
    setUrl(undefined);
    if (!cover || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void contentCoverUrl(cover).then((next) => current && setUrl(next ?? null));
    });
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      current = false;
    };
  }, [cover]);
  return (
    <div ref={ref} className="pack-cover-art">
      {url ? (
        <img
          className="pack-cover-art"
          src={url}
          alt=""
          draggable={false}
          onError={() => setUrl(null)}
        />
      ) : (
        (url === null && fallback) || <span className="transition-port-pending">{name}</span>
      )}
    </div>
  );
}
