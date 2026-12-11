import { useEffect, useState } from 'react';
import { desktop } from '../../services/desktop/client';
import {
  getTitleLibrary,
  titleLibraryChanged,
  type TitleLibrary,
} from '../../services/desktop/captions';

export function useTitleLibrary() {
  const [library, setLibrary] = useState<TitleLibrary>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let request = 0;
    const load = () => {
      const latest = ++request;
      void getTitleLibrary().then(
        (result) => {
          if (active && latest === request) {
            setLibrary(result);
            setError('');
          }
        },
        (problem) => {
          if (active && latest === request) setError(String(problem));
        },
      );
    };
    load();
    window.addEventListener(titleLibraryChanged, load);
    return () => {
      active = false;
      window.removeEventListener(titleLibraryChanged, load);
    };
  }, []);
  return { library, error };
}
