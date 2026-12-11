import { useEffect, useState } from 'react';

export type LibraryState<T> =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error'; message: string }
  | { status: 'ready'; library: T };

// Catalogs are read once per session; they change only when a library is reinstalled.
const pending = new Map<string, Promise<unknown>>();

/** Loads a local library catalog once; `null` from the loader means not installed. */
export function useLocalLibrary<T>(key: string, load: () => Promise<T | null>): LibraryState<T> {
  const [state, setState] = useState<LibraryState<T>>({ status: 'loading' });
  useEffect(() => {
    let active = true;
    if (!pending.has(key)) pending.set(key, load());
    (pending.get(key) as Promise<T | null>).then(
      (library) => {
        if (active) setState(library ? { status: 'ready', library } : { status: 'missing' });
      },
      (error: unknown) => {
        pending.delete(key);
        if (active) setState({ status: 'error', message: String(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [key, load]);
  return state;
}

/** Renders a long list in pages as its end scrolls into view. */
export function useIncrementalCount(total: number, resetKey: string, page = 120) {
  const [count, setCount] = useState(page);
  const [sentinel, setSentinel] = useState<HTMLElement | null>(null);
  useEffect(() => setCount(page), [resetKey, page]);
  useEffect(() => {
    if (!sentinel || count >= total) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setCount((n) => n + page);
      },
      { rootMargin: '400px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sentinel, count, total, page]);
  return { count: Math.min(count, total), sentinel: setSentinel };
}
