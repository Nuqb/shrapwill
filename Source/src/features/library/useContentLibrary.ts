import { useEffect, useSyncExternalStore } from 'react';
import {
  contentLibrary,
  loadContentLibrary,
  subscribeContentLibrary,
} from '../../services/desktop/contentLibrary';

/** The bundled content library; empty until loaded or when the pack is missing. */
export function useContentLibrary() {
  useEffect(() => void loadContentLibrary(), []);
  return useSyncExternalStore(subscribeContentLibrary, contentLibrary);
}
