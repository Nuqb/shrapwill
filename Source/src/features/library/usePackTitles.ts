import { useEffect, useRef, useState } from 'react';
import {
  contentCoverUrl,
  loadContentPack,
  type ContentBlob,
} from '../../services/desktop/contentPack';
import { packTitles, type PackTitle } from './packTitles';

/** Pack titles, updated once the content pack has loaded; empty when no pack is available. */
export function usePackTitles(): PackTitle[] {
  const [titles, setTitles] = useState<PackTitle[]>(packTitles);
  useEffect(() => {
    let live = true;
    void loadContentPack().then(() => {
      if (live) setTitles(packTitles());
    });
    return () => {
      live = false;
    };
  }, []);
  return titles;
}

/**
 * URL of a content blob, requested only once the element scrolls near the viewport so long
 * lists do not resolve every cover at once.
 */
export function useVisibleBlobUrl<T extends Element>(blob: ContentBlob | undefined) {
  const ref = useRef<T>(null);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const element = ref.current;
    if (!blob || !element) return;
    let live = true;
    const load = () =>
      void contentCoverUrl(blob).then((value) => {
        if (live) setUrl(value);
      });
    if (typeof IntersectionObserver === 'undefined') {
      load();
      return () => {
        live = false;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        load();
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [blob]);
  return { ref, url };
}
